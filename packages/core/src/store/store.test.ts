import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS, openDatabase, schemaVersion, Store, type NewStatement } from "./index.js";
import { migrate } from "./db.js";
import { DatabaseSync } from "./sqlite.js";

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

  it("migrates a version 4 database: existing steps and runs become round 1", () => {
    store.close();
    const old = join(dir, "v4.db");
    const db = new DatabaseSync(old);
    migrate(db, MIGRATIONS.slice(0, 4));
    expect(schemaVersion(db)).toBe(4);
    db.exec("INSERT INTO projects (id, main_path, slug, enabled) VALUES (1, '/p/a', 'a', 1)");
    db.exec(
      `INSERT INTO runs (id, project_id, task_id, run_number, state, factory_version, created_at, updated_at)
       VALUES (7, 1, 'TASK-1', 1, 'awaiting-human', 'abc', 1, 1)`,
    );
    db.exec("INSERT INTO steps (id, run_id, ordinal, role, state) VALUES (1, 7, 1, 'implement', 'done'), (2, 7, 2, 'verify', 'done')");
    db.close();

    store = Store.open(old);
    expect(store.getRun(7)!.round).toBe(1);
    expect(store.listSteps(7).map((s) => s.round)).toEqual([1, 1]);
    expect(store.createRun({ projectId: 1, taskId: "TASK-2", state: "queued", factoryVersion: "abc" }).round).toBe(1);
  });

  it("migrates a database without target_branch: old runs have no target, new ones store it", () => {
    store.close();
    const old = join(dir, "pre-target.db");
    const db = new DatabaseSync(old);
    migrate(db, MIGRATIONS.slice(0, MIGRATIONS.length - 2));
    db.exec("INSERT INTO projects (id, main_path, slug, enabled) VALUES (1, '/p/a', 'a', 1)");
    db.exec(
      `INSERT INTO runs (id, project_id, task_id, run_number, state, factory_version, created_at, updated_at)
       VALUES (7, 1, 'TASK-1', 1, 'awaiting-human', 'abc', 1, 1)`,
    );
    db.close();

    store = Store.open(old);
    expect(store.getRun(7)!.targetBranch).toBeNull();
    const run = store.createRun({ projectId: 1, taskId: "TASK-2", state: "queued", factoryVersion: "abc" });
    expect(run.targetBranch).toBeNull();
    store.updateRun(run.id, { targetBranch: "feature/TASK-1" });
    expect(store.getRun(run.id)!.targetBranch).toBe("feature/TASK-1");
  });

  it("migrates a database without resumes: old runs have no extra budget and old steps no resume", () => {
    store.close();
    const old = join(dir, "pre-resume.db");
    const db = new DatabaseSync(old);
    migrate(db, MIGRATIONS.slice(0, MIGRATIONS.length - 1));
    db.exec("INSERT INTO projects (id, main_path, slug, enabled) VALUES (1, '/p/a', 'a', 1)");
    db.exec(
      `INSERT INTO runs (id, project_id, task_id, run_number, state, factory_version, created_at, updated_at)
       VALUES (7, 1, 'TASK-1', 1, 'blocked', 'abc', 1, 1)`,
    );
    db.exec("INSERT INTO steps (id, run_id, ordinal, role, state) VALUES (1, 7, 1, 'implement', 'failed')");
    db.close();

    store = Store.open(old);
    expect(store.getRun(7)!.budgetExtraUsd).toBe(0);
    expect(store.listSteps(7).map((s) => s.resumeId)).toEqual([null]);
    expect(store.listResumes(7)).toEqual([]);
  });

  it("records resumes, finds the newest one no step has started, and links the step that started it", () => {
    const { run } = seedRun();
    const failed = store.createStep({ runId: run.id, role: "implement", state: "failed" });
    const first = store.addResume({ runId: run.id, role: "implement", round: 1, actor: "web", turns: 200, minutes: null, budgetUsd: null, lastStepId: failed.id });
    expect(first).toMatchObject({ actor: "web", turns: 200, minutes: null, budgetUsd: null, lastStepId: failed.id });
    expect(store.pendingResume(run.id)?.id).toBe(first.id);
    const resumed = store.createStep({ runId: run.id, role: "implement", state: "done" });
    store.updateStep(resumed.id, { resumeId: first.id });
    expect(store.getStep(resumed.id)!.resumeId).toBe(first.id);
    expect(store.pendingResume(run.id)).toBeUndefined();
    const second = store.addResume({ runId: run.id, role: "verify", round: 1, actor: "cli", turns: null, minutes: 30, budgetUsd: 2, lastStepId: resumed.id });
    expect(store.pendingResume(run.id)?.id).toBe(second.id);
    expect(store.listResumes(run.id).map((r) => r.id)).toEqual([first.id, second.id]);
    store.updateRun(run.id, { budgetExtraUsd: 2 });
    expect(store.getRun(run.id)!.budgetExtraUsd).toBe(2);
  });

  it("stamps new steps with the run's round and filters steps and outputs by round", () => {
    const { run } = seedRun();
    const first = store.createStep({ runId: run.id, role: "verify", state: "done" });
    store.saveStepOutput(first.id, { n: 1 });
    store.updateRun(run.id, { round: 2 });
    const second = store.createStep({ runId: run.id, role: "verify", state: "done" });
    store.saveStepOutput(second.id, { n: 2 });
    expect([first.round, second.round]).toEqual([1, 2]);
    expect(store.listSteps(run.id, 1).map((s) => s.id)).toEqual([first.id]);
    expect(store.listSteps(run.id, 2).map((s) => s.id)).toEqual([second.id]);
    expect(store.listSteps(run.id)).toHaveLength(2);
    expect(store.latestStepOutput(run.id, "verify", "done", 1)).toEqual({ n: 1 });
    expect(store.latestStepOutput(run.id, "verify", "done", 2)).toEqual({ n: 2 });
    expect(store.latestStepOutput(run.id, "verify", "done")).toEqual({ n: 2 });
    expect(store.latestStepOutput(run.id, "review", "done", 2)).toBeUndefined();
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

  it("saves a step's output and reads the newest one of a role", () => {
    const { run } = seedRun();
    const first = store.createStep({ runId: run.id, role: "verify", state: "done" });
    const second = store.createStep({ runId: run.id, role: "verify", state: "done" });
    const other = store.createStep({ runId: run.id, role: "implement", state: "done" });
    expect(store.latestStepOutput(run.id, "verify", "done")).toBeUndefined();
    store.saveStepOutput(first.id, { writeUp: "one" });
    store.saveStepOutput(other.id, { writeUp: "other" });
    expect(store.latestStepOutput(run.id, "verify", "done")).toEqual({ writeUp: "one" });
    store.saveStepOutput(second.id, { writeUp: "two" });
    expect(store.latestStepOutput(run.id, "verify", "done")).toEqual({ writeUp: "two" });
  });

  it("ignores the output of a step that is not in the asked-for state", () => {
    const { run } = seedRun();
    const finished = store.createStep({ runId: run.id, role: "verify", state: "done" });
    const failed = store.createStep({ runId: run.id, role: "verify", state: "failed" });
    store.saveStepOutput(finished.id, { writeUp: "good" });
    store.saveStepOutput(failed.id, { writeUp: "partial" });
    expect(store.latestStepOutput(run.id, "verify", "done")).toEqual({ writeUp: "good" });
    expect(store.latestStepOutput(run.id, "verify", "running")).toBeUndefined();
  });

  it("round-trips evidence results, replaces them wholesale and cascades with the run", () => {
    const { project, run } = seedRun();
    const rows = [
      { kind: "ac" as const, number: 1, name: null, text: "It works", result: "pass" as const, artifacts: ["a/b.log"], note: "ok" },
      { kind: "check" as const, number: null, name: "lint", text: "lint", result: "fail" as const, artifacts: [], note: "bad" },
    ];
    store.replaceEvidenceResults(run.id, rows);
    expect(store.listEvidenceResults(run.id)).toMatchObject(rows.map((r, i) => ({ ...r, runId: run.id, ordinal: i + 1 })));
    store.replaceEvidenceResults(run.id, [rows[0]!]);
    expect(store.listEvidenceResults(run.id)).toHaveLength(1);
    store.replaceEvidenceResults(run.id, []);
    expect(store.listEvidenceResults(run.id)).toEqual([]);
    store.replaceEvidenceResults(run.id, rows);
    store.db.prepare("DELETE FROM projects WHERE id = ?").run(project.id);
    expect(store.db.prepare("SELECT COUNT(*) AS n FROM evidence_results").get()).toEqual({ n: 0 });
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

  it("attributes only new session spend across rounds, missing results and lower snapshots", () => {
    const { run } = seedRun();
    const add = (sessionId: string | null, costUsd: number | null, round = 1) => {
      store.updateRun(run.id, { round });
      const step = store.createStep({ runId: run.id, role: "fix", state: "done" });
      store.recordSessionMetrics(step.id, { sessionId, costUsd });
      return step.id;
    };
    add("a", 3);
    add("b", 1);
    add("a", null);
    add("a", 0);
    add("a", 3);
    add(null, 2);
    add(null, 4);
    const last = add("a", 5, 2);
    expect(store.listSteps(run.id).map(s => s.costUsd)).toEqual([3, 1, null, 0, 0, 2, 4, 2]);
    expect(store.getStep(last)?.costUsd).toBe(2);
    expect(store.listSteps(run.id, 2).map(s => s.costUsd)).toEqual([2]);
    expect(store.getRunCostUsd(run.id)).toBe(12);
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

  it("stores an approve-plan decision next to the others", () => {
    const { run } = seedRun();
    store.addDecision({ runId: run.id, kind: "approve-plan", comment: "plan approved by cli" });
    store.addDecision({ runId: run.id, kind: "abort" });
    expect(store.listDecisions(run.id).map((d) => d.kind)).toEqual(["approve-plan", "abort"]);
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

describe("statements", () => {
  const row = (title: string, extra: Partial<NewStatement> = {}): NewStatement => ({ kind: "verdict", title, author: "verify:m", ...extra });
  const stepOf = (runId: number, role: string, state = "done") => store.createStep({ runId, role, state });

  it("creates the table with every part of a statement", () => {
    const names = (store.db.prepare("PRAGMA table_info(statements)").all() as { name: string }[]).map((c) => c.name);
    expect(names).toEqual([
      "id", "run_id", "ref", "kind", "title", "body", "about", "reply_to", "replaces", "next", "status", "severity", "proof", "data", "author", "step_id", "ordinal", "round", "at",
    ]);
  });

  it("stores and returns every part, with defaults for the ones left out", () => {
    const { run } = seedRun();
    const step = stepOf(run.id, "verify");
    const [full, bare] = store.addStatements(run.id, step.id, 2, [
      row("AC 1: pass", {
        kind: "problem",
        body: "text",
        about: [{ type: "statement", ref: "s9" }, { type: "hunk", path: "a.ts", startLine: 1, endLine: 3 }],
        replyTo: ["s1"],
        replaces: ["s2"],
        next: "later",
        status: "pass",
        severity: "yellow",
        proof: [{ method: "test", artifacts: ["a.log"], hunks: [{ path: "a.ts", startLine: 1, endLine: 2 }], excerpt: "q" }],
        data: { command: "t", exitCode: 1 },
      }),
      row("bare"),
    ]);
    expect(full).toMatchObject({
      ref: "s1", kind: "problem", body: "text", replyTo: ["s1"], replaces: ["s2"], next: "later", status: "pass", severity: "yellow",
      data: { command: "t", exitCode: 1 }, author: "verify:m", stepId: step.id, ordinal: 1, round: 2,
    });
    expect(full!.about).toHaveLength(2);
    expect(full!.proof[0]).toMatchObject({ method: "test", artifacts: ["a.log"] });
    expect(bare).toMatchObject({ ref: "s2", ordinal: 2, body: "", about: [], replyTo: [], replaces: [], next: null, status: null, severity: null, proof: [], data: null });
    expect(typeof full!.at).toBe("number");
  });

  it("numbers the short ids per run, and never repeats or changes one", () => {
    const { project, run } = seedRun();
    const other = store.createRun({ projectId: project.id, taskId: "TASK-2", state: "queued", factoryVersion: "abc123" });
    store.addStatements(run.id, null, 1, [row("a", { kind: "should" }), row("b", { kind: "should" })]);
    const step = stepOf(run.id, "verify");
    store.addStatements(run.id, step.id, 1, [row("c")]);
    store.addStatements(other.id, null, 1, [row("x", { kind: "should" })]);
    expect(store.listStatements(run.id).map((s) => s.ref)).toEqual(["s1", "s2", "s3"]);
    expect(store.listStatements(other.id).map((s) => s.ref)).toEqual(["s1"]);
    expect(() => store.db.prepare("INSERT INTO statements (run_id, ref, kind, title, author, ordinal, round, at) VALUES (?, 's1', 'note', 't', 'a', 9, 1, 1)").run(run.id)).toThrow();
  });

  it("writes a step's rows once", () => {
    const { run } = seedRun();
    const step = stepOf(run.id, "verify");
    expect(store.addStatements(run.id, step.id, 1, [row("a"), row("b")])).toHaveLength(2);
    expect(store.addStatements(run.id, step.id, 1, [row("a"), row("b")])).toEqual([]);
    expect(store.listStatements(run.id)).toHaveLength(2);
  });

  it("ignores the rows of steps that failed, were interrupted or were run again", () => {
    const { run } = seedRun();
    const failed = stepOf(run.id, "verify", "failed");
    const interrupted = stepOf(run.id, "verify", "interrupted");
    const first = stepOf(run.id, "verify");
    const second = stepOf(run.id, "verify");
    const review = stepOf(run.id, "review");
    const running = stepOf(run.id, "evidence", "running");
    for (const s of [failed, interrupted, first, second, review, running]) store.addStatements(run.id, s.id, 1, [row(`from ${s.id}`)]);
    store.addStatements(run.id, null, 1, [row("should", { kind: "should" })]);
    expect(store.listStatements(run.id).map((s) => s.title)).toEqual([`from ${second.id}`, `from ${review.id}`, "should"]);
  });

  it("lists one round or one kind", () => {
    const { run } = seedRun();
    store.addStatements(run.id, null, 1, [row("s", { kind: "should" })]);
    const one = stepOf(run.id, "verify");
    store.addStatements(run.id, one.id, 1, [row("v1")]);
    store.updateRun(run.id, { round: 2 });
    const two = stepOf(run.id, "verify");
    store.addStatements(run.id, two.id, 2, [row("v2")]);
    expect(store.listStatements(run.id, { round: 2 }).map((s) => s.title)).toEqual(["v2"]);
    expect(store.listStatements(run.id, { round: 1 }).map((s) => s.title)).toEqual(["s", "v1"]);
    expect(store.listStatements(run.id, { kind: "should" }).map((s) => s.title)).toEqual(["s"]);
    expect(store.hasShoulds(run.id)).toBe(true);
  });

  it("does not count the shoulds of a plan's steps as the run's shoulds", () => {
    const { run } = seedRun();
    store.addStatements(run.id, null, 1, [row("step", { kind: "should", data: { scenario: "S", spec: "s", step: 1, text: "t", planStepId: 5 } })]);
    expect(store.hasShoulds(run.id)).toBe(false);
    expect(store.hasPlanStepShoulds(run.id, 5)).toBe(true);
    expect(store.hasPlanStepShoulds(run.id, 6)).toBe(false);
    store.addStatements(run.id, null, 1, [row("task", { kind: "should", data: { source: "ac", number: 1 } })]);
    expect(store.hasShoulds(run.id)).toBe(true);
  });

  it("deletes a run's rows with the run", () => {
    const { run } = seedRun();
    store.addStatements(run.id, stepOf(run.id, "verify").id, 1, [row("a")]);
    store.db.prepare("DELETE FROM runs WHERE id = ?").run(run.id);
    expect(store.db.prepare("SELECT COUNT(*) AS n FROM statements").get()).toEqual({ n: 0 });
  });
});
