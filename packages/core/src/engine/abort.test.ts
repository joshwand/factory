import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { budgetsSchema, modelsSchema } from "../config/schema.js";
import type { SessionRunner } from "../runner/types.js";
import { Store, type Project, type Run } from "../store/index.js";
import { QUEUED_RUN_STATE } from "../watcher/evaluate.js";
import { testConfig } from "../watcher/test-helpers.js";
import { ABORT_ERROR_CODE, RUN_STATE } from "./constants.js";
import { AbortError, RunEngine, type EngineBacklog } from "./engine.js";

const VERSION = "v-test";
const ACTOR = "web";
const BLOCK_REASON = "factory turn limit reached";

class CommentLog {
  comments: { taskId: string; text: string; author: string }[] = [];
  fail = false;
  async addComment(taskId: string, text: string, author: string) {
    if (this.fail) throw new Error("comment failed");
    this.comments.push({ taskId, text, author });
    return { status: "applied" } as const;
  }
  statuses: string[] = [];
  async setStatus(_taskId: string, status: string) {
    this.statuses.push(status);
    return { status: "applied" } as const;
  }
}

let home: string;
let store: Store;
let project: Project;
let backlog: CommentLog;
let available: boolean;
let logs: string[];

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "factory-abort-home-"));
  store = Store.open(join(home, "state.db"));
  project = store.upsertProject({ mainPath: home, slug: "proj" });
  backlog = new CommentLog();
  available = true;
  logs = [];
});

afterEach(async () => {
  store.close();
  await rm(home, { recursive: true, force: true });
});

function engine(): RunEngine {
  return new RunEngine({
    store,
    runner: {} as SessionRunner,
    factoryHome: home,
    factoryVersion: VERSION,
    budgets: budgetsSchema.parse({}),
    models: modelsSchema.parse({}),
    webPort: () => 1,
    log: (m) => logs.push(m),
    resolveProject: async () =>
      available ? { path: home, config: testConfig({}), backlogDir: "backlog", backlog: backlog as unknown as EngineBacklog } : undefined,
  });
}

function runIn(state: string, taskId = "TASK-1"): Run {
  const run = store.createRun({ projectId: project.id, taskId, state, factoryVersion: VERSION });
  if (state === RUN_STATE.blocked) store.updateRun(run.id, { outcome: BLOCK_REASON });
  return run;
}

const codeOf = async (promise: Promise<unknown>) => {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(AbortError);
  return (err as AbortError).code;
};

describe("abortRun", () => {
  it("moves a blocked run to aborted, records time and actor, and comments on the task", async () => {
    const run = runIn(RUN_STATE.blocked);
    const before = Date.now();
    await engine().abortRun(run.id, ACTOR);

    const after = store.getRun(run.id)!;
    expect(after.state).toBe(RUN_STATE.aborted);
    expect(after.outcome).toBe(BLOCK_REASON);
    const decisions = store.listDecisions(run.id);
    expect(decisions).toHaveLength(1);
    expect(decisions[0]).toMatchObject({ kind: "abort", comment: "aborted by web" });
    expect(decisions[0]!.at).toBeGreaterThanOrEqual(before);
    expect(backlog.comments).toEqual([
      { taskId: "TASK-1", text: `executor: factory\nrun: ${run.id}\naborted by: web`, author: "factory" },
    ]);
    expect(backlog.statuses).toEqual([]);
    expect(store.getOpenRun(project.id, "TASK-1")).toBeUndefined();
    expect(store.listRunsForTask(project.id, "TASK-1")).toHaveLength(1);
  });

  it("still aborts when the project is unavailable, without a comment", async () => {
    const run = runIn(RUN_STATE.blocked);
    available = false;
    await engine().abortRun(run.id, ACTOR);
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.aborted);
    expect(backlog.comments).toEqual([]);
  });

  it("still aborts when the comment write fails, and logs it", async () => {
    const run = runIn(RUN_STATE.blocked);
    backlog.fail = true;
    await engine().abortRun(run.id, ACTOR);
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.aborted);
    expect(logs.join("\n")).toContain("could not comment the abort");
  });

  it("refuses an unknown run", async () => {
    expect(await codeOf(engine().abortRun(9999, ACTOR))).toBe(ABORT_ERROR_CODE.notFound);
  });

  it.each([RUN_STATE.aborted, RUN_STATE.merging, "done"])(
    "refuses a %s run and changes nothing",
    async (state) => {
      const run = runIn(state);
      const eventsBefore = store.listEvents({ projectId: project.id }).length;
      expect(await codeOf(engine().abortRun(run.id, ACTOR))).toBe(ABORT_ERROR_CODE.notBlocked);
      expect(store.getRun(run.id)!.state).toBe(state);
      expect(store.listDecisions(run.id)).toEqual([]);
      expect(store.listEvents({ projectId: project.id })).toHaveLength(eventsBefore);
      expect(backlog.comments).toEqual([]);
    },
  );

  it("refuses the second of two aborts", async () => {
    const run = runIn(RUN_STATE.blocked);
    const eng = engine();
    await eng.abortRun(run.id, ACTOR);
    expect(await codeOf(eng.abortRun(run.id, ACTOR))).toBe(ABORT_ERROR_CODE.notBlocked);
    expect(store.listDecisions(run.id)).toHaveLength(1);
  });

  it("refuses while the engine is stopping", async () => {
    const run = runIn(RUN_STATE.blocked);
    const eng = engine();
    await eng.stop();
    expect(await codeOf(eng.abortRun(run.id, ACTOR))).toBe(ABORT_ERROR_CODE.stopping);
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.blocked);
  });
});

describe("abortRun on a run that is not blocked and has no live session", () => {
  it.each([QUEUED_RUN_STATE, RUN_STATE.awaitingHuman, RUN_STATE.implement])("aborts a %s run, records the decision and comments", async (state) => {
    const run = runIn(state);
    await engine().abortRun(run.id, ACTOR);
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.aborted);
    expect(store.listDecisions(run.id)).toMatchObject([{ kind: "abort", comment: "aborted by web" }]);
    expect(backlog.comments[0]!.text).toBe(`executor: factory\nrun: ${run.id}\naborted by: web\nsession stopped in state: ${state}`);
  });
});

describe("retryRun", () => {
  it("aborts the blocked run and queues a fresh run for the same task in one action", async () => {
    const run = runIn(RUN_STATE.blocked);
    const fresh = await engine().retryRun(run.id, ACTOR);

    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.aborted);
    expect(fresh).toMatchObject({ taskId: "TASK-1", projectId: project.id, runNumber: 2, state: RUN_STATE.queued, factoryVersion: VERSION });
    expect(store.getOpenRun(project.id, "TASK-1")!.id).toBe(fresh.id);
    expect(store.listDecisions(run.id)[0]).toMatchObject({ kind: "abort", comment: "aborted by web" });
    expect(backlog.comments).toHaveLength(1);
    expect(backlog.comments[0]!.text).toContain("aborted by: web");
    expect(backlog.comments[0]!.text).toContain("retry: run 2 queued");
    // The task status is left alone: the user does not have to move it.
    expect(backlog.statuses).toEqual([]);
  });

  it("retries a run waiting for the human by aborting it and queueing a fresh one", async () => {
    const run = runIn(RUN_STATE.awaitingHuman);
    const fresh = await engine().retryRun(run.id, ACTOR);
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.aborted);
    expect(fresh.state).toBe(RUN_STATE.queued);
  });

  it("refuses a run that is merging and queues nothing", async () => {
    const run = runIn(RUN_STATE.merging);
    expect(await codeOf(engine().retryRun(run.id, ACTOR))).toBe(ABORT_ERROR_CODE.notBlocked);
    expect(store.listRunsForTask(project.id, "TASK-1")).toHaveLength(1);
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.merging);
  });

  it("refuses an unknown run", async () => {
    expect(await codeOf(engine().retryRun(9999, ACTOR))).toBe(ABORT_ERROR_CODE.notFound);
  });
});
