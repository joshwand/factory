import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import type { WriteResult } from "../backlog/adapter.js";
import { Store, type Project } from "../store/index.js";
import { RUN_LABEL_PREFIX, RUN_STATE } from "./constants.js";
import { RunLabelSync, runLabelChange, type RunLabelBacklog } from "./run-labels.js";

const APPLIED: WriteResult = { status: "applied" };

/** A backlog that keeps labels in memory and applies label edits like the CLI does. */
class FakeBacklog implements RunLabelBacklog {
  labels = new Map<string, string[]>();
  writes: Array<{ taskId: string; add: readonly string[]; remove: readonly string[] }> = [];
  /** Resolves before each write finishes, so a test can interleave state changes. */
  beforeWrite: (() => Promise<void>) | undefined;
  failWrites = false;
  failReads = false;
  getTaskCalls = 0;

  async listTasks() {
    return [...this.labels].map(([id, labels]) => ({ id, labels }));
  }
  async getTask(taskId: string) {
    this.getTaskCalls++;
    if (this.failReads) throw new Error("task not found");
    return { labels: [...(this.labels.get(taskId) ?? [])] };
  }
  async setLabels(taskId: string, change: { add: readonly string[]; remove: readonly string[] }) {
    await this.beforeWrite?.();
    if (this.failWrites) throw new Error("backlog write failed");
    this.writes.push({ taskId, ...change });
    const next = (this.labels.get(taskId) ?? []).filter((l) => !change.remove.includes(l));
    this.labels.set(taskId, [...next, ...change.add.filter((l) => !next.includes(l))]);
    return APPLIED;
  }
}

let home: string;
let store: Store;
let project: Project;
let backlog: FakeBacklog;
let warn: Mock<(message: string, fields?: Record<string, unknown>) => void>;
let sync: RunLabelSync;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "factory-labels-"));
  store = Store.open(join(home, "state.db"));
  project = store.upsertProject({ mainPath: home, slug: "proj" });
  backlog = new FakeBacklog();
  warn = vi.fn<(message: string, fields?: Record<string, unknown>) => void>();
  sync = new RunLabelSync({ store, backlogFor: async () => backlog, warn });
  sync.start();
});

afterEach(async () => {
  await sync.stop();
  store.close();
  await rm(home, { recursive: true, force: true });
});

const newRun = (taskId: string, state: string = RUN_STATE.queued) =>
  store.createRun({ projectId: project.id, taskId, state, factoryVersion: "v" });
const factoryLabels = (taskId: string) => (backlog.labels.get(taskId) ?? []).filter((l) => l.startsWith(RUN_LABEL_PREFIX));

describe("runLabelChange", () => {
  it("adds the wanted label, removes other factory labels and ignores the rest", () => {
    expect(runLabelChange(["keep-me", "factory:queued"], "factory:plan")).toEqual({ add: ["factory:plan"], remove: ["factory:queued"] });
    expect(runLabelChange(["factory:plan"], "factory:plan")).toEqual({ add: [], remove: [] });
    expect(runLabelChange(["keep-me", "factory:plan"], undefined)).toEqual({ add: [], remove: ["factory:plan"] });
    expect(runLabelChange(["keep-me"], undefined)).toEqual({ add: [], remove: [] });
  });
});

describe("RunLabelSync", () => {
  it("labels a new run with its state and moves the label through each state, one factory label at a time", async () => {
    const run = newRun("TASK-1");
    await sync.idle();
    expect(factoryLabels("TASK-1")).toEqual(["factory:queued"]);
    const states = [RUN_STATE.claimed, RUN_STATE.plan, RUN_STATE.awaitingPlan, RUN_STATE.implement, RUN_STATE.awaitingHuman, RUN_STATE.blocked];
    for (const state of states) {
      store.updateRun(run.id, { state });
      await sync.idle();
      expect(factoryLabels("TASK-1")).toEqual([`factory:${state}`]);
    }
  });

  it.each([RUN_STATE.done, RUN_STATE.aborted])("removes the label when the run ends in %s", async (state) => {
    const run = newRun("TASK-1");
    await sync.idle();
    store.updateRun(run.id, { state });
    await sync.idle();
    expect(factoryLabels("TASK-1")).toEqual([]);
  });

  it("keeps the blocked label on a blocked run", async () => {
    newRun("TASK-1", RUN_STATE.blocked);
    await sync.idle();
    expect(factoryLabels("TASK-1")).toEqual(["factory:blocked"]);
  });

  it("leaves operator labels, including the feature branch opt-out, alone", async () => {
    backlog.labels.set("TASK-1", ["keep-me", "no-feature-branch"]);
    const run = newRun("TASK-1");
    await sync.idle();
    store.updateRun(run.id, { state: RUN_STATE.plan });
    await sync.idle();
    store.updateRun(run.id, { state: RUN_STATE.aborted });
    await sync.idle();
    expect(backlog.labels.get("TASK-1")).toEqual(["keep-me", "no-feature-branch"]);
    for (const write of backlog.writes) {
      expect([...write.add, ...write.remove].every((l) => l.startsWith(RUN_LABEL_PREFIX))).toBe(true);
    }
  });

  it("writes nothing when the task already has the right label", async () => {
    backlog.labels.set("TASK-1", ["factory:queued"]);
    newRun("TASK-1");
    await sync.idle();
    expect(backlog.writes).toEqual([]);
  });

  it("follows the open run of a task whose earlier run has ended", async () => {
    const old = newRun("TASK-1");
    store.updateRun(old.id, { state: RUN_STATE.aborted });
    await sync.idle();
    newRun("TASK-1", RUN_STATE.plan);
    await sync.idle();
    expect(factoryLabels("TASK-1")).toEqual(["factory:plan"]);
    store.updateRun(old.id, { outcome: "late edit to the old run" });
    await sync.idle();
    expect(factoryLabels("TASK-1")).toEqual(["factory:plan"]);
  });

  it("finishes writes of a task in order and writes only the newest state after a quick series of changes", async () => {
    const run = newRun("TASK-1");
    await sync.idle();
    backlog.writes = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    backlog.beforeWrite = async () => {
      backlog.beforeWrite = undefined;
      await gate;
    };
    store.updateRun(run.id, { state: RUN_STATE.claimed });
    await vi.waitFor(() => expect(backlog.beforeWrite).toBeUndefined());
    for (const state of [RUN_STATE.worktree, RUN_STATE.prepare, RUN_STATE.plan]) store.updateRun(run.id, { state });
    release();
    await sync.idle();
    expect(factoryLabels("TASK-1")).toEqual(["factory:plan"]);
    expect(backlog.writes).toEqual([
      { taskId: "TASK-1", add: ["factory:claimed"], remove: ["factory:queued"] },
      { taskId: "TASK-1", add: ["factory:plan"], remove: ["factory:claimed"] },
    ]);
  });

  it("logs a failed write and keeps going, without throwing into the store write", async () => {
    backlog.failWrites = true;
    const run = newRun("TASK-1");
    await sync.idle();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]![1]).toMatchObject({ taskId: "TASK-1", error: "backlog write failed" });
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.queued);
    backlog.failWrites = false;
    store.updateRun(run.id, { state: RUN_STATE.plan });
    await sync.idle();
    expect(factoryLabels("TASK-1")).toEqual(["factory:plan"]);
  });

  it("logs a task that cannot be read (deleted or archived) and leaves the run state alone", async () => {
    backlog.failReads = true;
    const run = newRun("TASK-1");
    await sync.idle();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.queued);
  });

  it("ignores changes that are not run changes", async () => {
    const run = newRun("TASK-1");
    await sync.idle();
    const reads = backlog.getTaskCalls;
    store.createStep({ runId: run.id, role: "claim", state: "running" } as never);
    await sync.idle();
    expect(backlog.getTaskCalls).toBe(reads);
  });

  it("stops following changes after stop", async () => {
    await sync.stop();
    newRun("TASK-1");
    await sync.idle();
    expect(backlog.writes).toEqual([]);
  });
});

describe("RunLabelSync.reconcile", () => {
  it("labels tasks with an open run, including parked ones, and clears labels from tasks with no open run", async () => {
    await sync.stop();
    newRun("TASK-1", RUN_STATE.awaitingPlan);
    newRun("TASK-2", RUN_STATE.blocked);
    const ended = newRun("TASK-3");
    store.updateRun(ended.id, { state: RUN_STATE.done });
    backlog.labels.set("TASK-2", ["keep-me", "factory:queued"]);
    backlog.labels.set("TASK-3", ["factory:merging", "keep-me"]);
    backlog.labels.set("TASK-4", ["unrelated"]);
    await sync.reconcile();
    expect(backlog.labels.get("TASK-1")).toEqual(["factory:awaiting-plan"]);
    expect(backlog.labels.get("TASK-2")).toEqual(["keep-me", "factory:blocked"]);
    expect(backlog.labels.get("TASK-3")).toEqual(["keep-me"]);
    expect(backlog.labels.get("TASK-4")).toEqual(["unrelated"]);
    expect(backlog.writes.map((w) => w.taskId).sort()).toEqual(["TASK-1", "TASK-2", "TASK-3"]);
  });

  it("logs a project whose backlog cannot be listed and carries on", async () => {
    await sync.stop();
    newRun("TASK-1");
    backlog.listTasks = async () => {
      throw new Error("list failed");
    };
    await sync.reconcile();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
