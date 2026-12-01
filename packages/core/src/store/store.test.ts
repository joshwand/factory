import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS, openDatabase, schemaVersion, Store } from "./index.js";

let dir: string;
let file: string;
let store: Store;
let clock: number;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "factory-store-"));
  file = join(dir, "state.db");
  clock = 1000;
  store = Store.open(file, () => ++clock);
});

afterEach(() => {
  try {
    store.close();
  } catch {
    // already closed by the test
  }
  rmSync(dir, { recursive: true, force: true });
});

function seedRun() {
  const project = store.upsertProject({ mainPath: "/p/a", slug: "a" });
  const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "queued", factoryVersion: "abc123" });
  return { project, run };
}

describe("migrations", () => {
  it("migrates an empty file to the latest version with WAL and foreign keys", () => {
    expect(schemaVersion(store.db)).toBe(MIGRATIONS.length);
    const mode = store.db.prepare("PRAGMA journal_mode").get() as { journal_mode: string };
    expect(mode.journal_mode).toBe("wal");
    const fk = store.db.prepare("PRAGMA foreign_keys").get() as { foreign_keys: number };
    expect(fk.foreign_keys).toBe(1);
  });

  it("reopens without re-applying migrations and keeps data", () => {
    const { run } = seedRun();
    store.close();
    const db = openDatabase(file);
    expect(schemaVersion(db)).toBe(MIGRATIONS.length);
    db.close();
    store = Store.open(file);
    expect(store.getRun(run.id)?.taskId).toBe("TASK-1");
    expect(store.listProjects()).toHaveLength(1);
  });

  it("stores operator questions, answers them and cascades with the run", () => {
    const { run } = seedRun();
    const step = store.createStep({ runId: run.id, role: "implement", state: "asked" });
    const changes: string[] = [];
    store.onChange((c) => changes.push(c.kind));
    const q1 = store.addQuestion({ runId: run.id, stepId: step.id, question: "One?" });
    store.addQuestion({ runId: run.id, stepId: step.id, question: "Two?" });
    expect(changes).toEqual(["run", "run"]);
    expect(q1).toMatchObject({ question: "One?", reply: null, repliedAt: null });
    expect(store.openQuestions(run.id)).toHaveLength(2);

    store.answerQuestion(q1.id, "yes");
    expect(store.openQuestions(run.id).map((q) => q.question)).toEqual(["Two?"]);
    expect(store.answerQuestions(run.id, "no")).toHaveLength(1);
    expect(store.listQuestions(run.id).map((q) => q.reply)).toEqual(["yes", "no"]);
    expect(store.openQuestions(run.id)).toHaveLength(0);
  });

  it("rejects a foreign-key violation", () => {
    expect(() => store.createRun({ projectId: 999, taskId: "TASK-1", state: "queued", factoryVersion: "v" })).toThrow(/FOREIGN KEY/);
  });
});

describe("projects and snapshots", () => {
  it("upserts projects by path and tracks enabled and error", () => {
    const p = store.upsertProject({ mainPath: "/p/a", slug: "a" });
    const again = store.upsertProject({ mainPath: "/p/a", slug: "a2", enabled: false });
    expect(again.id).toBe(p.id);
    expect(again).toMatchObject({ slug: "a2", enabled: false, lastError: null });
    store.setProjectError(p.id, "boom");
    store.setProjectEnabled(p.id, true);
    expect(store.getProject(p.id)).toMatchObject({ enabled: true, lastError: "boom" });
  });

  it("upserts, lists and deletes task snapshots", () => {
    const p = store.upsertProject({ mainPath: "/p/a", slug: "a" });
    const base = { projectId: p.id, taskId: "TASK-1", status: "ready", assignees: ["@factory"], title: "t", raw: { id: "TASK-1" } };
    store.upsertTaskSnapshot(base);
    store.upsertTaskSnapshot({ ...base, status: "active", title: "t2" });
    store.upsertTaskSnapshot({ ...base, taskId: "TASK-2" });
    const list = store.listTaskSnapshots(p.id);
    expect(list.map((s) => s.taskId)).toEqual(["TASK-1", "TASK-2"]);
    expect(list[0]).toMatchObject({ status: "active", title: "t2", assignees: ["@factory"], raw: { id: "TASK-1" } });
    store.deleteTaskSnapshot(p.id, "TASK-2");
    expect(store.getTaskSnapshot(p.id, "TASK-2")).toBeUndefined();
  });
});

describe("runs and steps", () => {
  it("numbers runs per task and finds the open run", () => {
    const { project, run } = seedRun();
    expect(run).toMatchObject({ runNumber: 1, factoryVersion: "abc123" });
    expect(store.getOpenRun(project.id, "TASK-1")?.id).toBe(run.id);
    store.updateRun(run.id, { state: "aborted", outcome: "aborted" });
    expect(store.getOpenRun(project.id, "TASK-1")).toBeUndefined();
    const second = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "queued", factoryVersion: "abc123" });
    expect(second.runNumber).toBe(2);
    store.updateRun(second.id, { state: "implement", branch: "factory/TASK-1-r2", worktreePath: "/w", baseSha: "deadbeef" });
    expect(store.getRun(second.id)).toMatchObject({ branch: "factory/TASK-1-r2", worktreePath: "/w", baseSha: "deadbeef" });
    expect(store.listOpenRuns(project.id).map((r) => r.id)).toEqual([second.id]);
    expect(store.listRunsForTask(project.id, "TASK-1")).toHaveLength(2);
    expect(store.listRuns({ state: "aborted" })).toHaveLength(1);
    expect(second.updatedAt).toBeGreaterThanOrEqual(second.createdAt);
  });

  it("creates ordered steps and records session metrics", () => {
    const { run } = seedRun();
    const s1 = store.createStep({ runId: run.id, role: "implement", state: "running", startedAt: 5, settingSources: ["project", "user"] });
    const s2 = store.createStep({ runId: run.id, role: "verify", state: "pending" });
    expect([s1.ordinal, s2.ordinal]).toEqual([1, 2]);
    store.updateStep(s1.id, { childPid: 4242 });
    store.recordSessionMetrics(s1.id, {
      sessionId: "sess-1",
      model: "opus",
      turns: 7,
      durationMs: 1000,
      durationApiMs: 800,
      inputTokens: 10,
      outputTokens: 20,
      cacheReadTokens: 30,
      cacheCreateTokens: 40,
      costUsd: 1.25,
      exitSubtype: "success",
    });
    store.updateStep(s1.id, { state: "done", endedAt: 99, error: null });
    expect(store.getStep(s1.id)).toMatchObject({
      sessionId: "sess-1",
      childPid: 4242,
      settingSources: ["project", "user"],
      cacheCreateTokens: 40,
      costUsd: 1.25,
      state: "done",
      endedAt: 99,
    });
    expect(store.listSteps(run.id).map((s) => s.role)).toEqual(["implement", "verify"]);
    expect(store.listStepsInState("pending")).toHaveLength(1);
    store.recordSessionMetrics(s2.id, { costUsd: 0.75 });
    expect(store.getRunCostUsd(run.id)).toBe(2);
  });

  it("rejects an unknown patch field", () => {
    const { run } = seedRun();
    expect(() => store.updateRun(run.id, { bogus: 1 } as never)).toThrow(/unknown runs field/);
  });
});

describe("findings and decisions", () => {
  it("adds, filters and updates findings", () => {
    const { run } = seedRun();
    const step = store.createStep({ runId: run.id, role: "review", state: "done" });
    const f = store.addFinding({ runId: run.id, stepId: step.id, severity: "blocking", file: "a.ts", line: 3, summary: "bad", scenario: "when x" });
    store.addFinding({ runId: run.id, stepId: step.id, severity: "nit", summary: "meh" });
    expect(f).toMatchObject({ status: "open", file: "a.ts", line: 3 });
    expect(store.listFindings(run.id, { severity: "blocking" })).toHaveLength(1);
    store.setFindingStatus(f.id, "fixed");
    expect(store.listFindings(run.id, { status: "open" })).toHaveLength(1);
    expect(store.listFindings(run.id)).toHaveLength(2);
  });

  it("rejects an invalid severity", () => {
    const { run } = seedRun();
    const step = store.createStep({ runId: run.id, role: "review", state: "done" });
    expect(() => store.addFinding({ runId: run.id, stepId: step.id, severity: "huge" as never, summary: "x" })).toThrow(/CHECK/);
  });

  it("adds and lists decisions in order", () => {
    const { run } = seedRun();
    store.addDecision({ runId: run.id, kind: "send_back", comment: "more tests" });
    store.addDecision({ runId: run.id, kind: "approve" });
    expect(store.listDecisions(run.id).map((d) => [d.kind, d.comment])).toEqual([
      ["send_back", "more tests"],
      ["approve", null],
    ]);
  });
});

describe("events and held writes", () => {
  it("appends and consumes events once, in order", () => {
    const p = store.upsertProject({ mainPath: "/p/a", slug: "a" });
    store.appendEvent({ projectId: p.id, kind: "task.created", taskId: "TASK-1", payload: { a: 1 } });
    store.appendEvent({ projectId: p.id, kind: "task.removed", taskId: "TASK-2" });
    expect(store.listUnprocessedEvents()).toHaveLength(2);
    const first = store.consumeEvents(1);
    expect(first).toMatchObject([{ kind: "task.created", payload: { a: 1 }, processed: true }]);
    expect(store.listUnprocessedEvents().map((e) => e.kind)).toEqual(["task.removed"]);
    expect(store.consumeEvents()).toHaveLength(1);
    expect(store.consumeEvents()).toHaveLength(0);
    expect(store.listEvents({ projectId: p.id, taskId: "TASK-1" })).toHaveLength(1);
  });

  it("holds writes in order and marks them flushed", () => {
    const p = store.upsertProject({ mainPath: "/p/a", slug: "a" });
    const w1 = store.enqueueHeldWrite(p.id, { op: "status", value: "active" });
    const w2 = store.enqueueHeldWrite(p.id, { op: "comment" });
    expect([w1.ordinal, w2.ordinal]).toEqual([1, 2]);
    store.markHeldWriteFlushed(w1.id);
    const pending = store.listPendingHeldWrites(p.id);
    expect(pending.map((w) => w.id)).toEqual([w2.id]);
    expect(pending[0]!.payload).toEqual({ op: "comment" });
  });

  it("cascades project deletion", () => {
    const { project, run } = seedRun();
    store.db.prepare("DELETE FROM projects WHERE id = ?").run(project.id);
    expect(store.getRun(run.id)).toBeUndefined();
  });
});
