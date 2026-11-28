import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { budgetsSchema, modelsSchema } from "../config/schema.js";
import type { SessionResult, SessionRunInput, SessionRunner } from "../runner/types.js";
import { Store, type Project } from "../store/index.js";
import { makeGitRepo, testConfig, TEST_STATUSES } from "../watcher/test-helpers.js";
import { RUN_STATE, STEP_STATE, MAX_STEP_ATTEMPTS } from "./constants.js";
import { RunEngine, type EngineBacklog } from "./engine.js";

const VERSION = "v-test";

function okResult(overrides: Partial<SessionResult> = {}): SessionResult {
  return {
    sessionId: "sess-1",
    exitSubtype: "success",
    limitHit: null,
    isError: false,
    error: null,
    resultText: "done",
    turns: 3,
    costUsd: 0.5,
    ...overrides,
  };
}

class FakeRunner implements SessionRunner {
  inputs: SessionRunInput[] = [];
  active = 0;
  maxActive = 0;
  constructor(private behavior: (input: SessionRunInput) => Promise<SessionResult> | SessionResult = () => okResult()) {}
  async run<T>(input: SessionRunInput<T>): Promise<SessionResult<T>> {
    this.inputs.push(input as SessionRunInput);
    this.active++;
    this.maxActive = Math.max(this.maxActive, this.active);
    try {
      await new Promise((r) => setTimeout(r, 1));
      return (await this.behavior(input as SessionRunInput)) as SessionResult<T>;
    } finally {
      this.active--;
    }
  }
}

class FakeBacklog implements EngineBacklog {
  statuses: Array<{ taskId: string; status: string }> = [];
  comments: Array<{ taskId: string; text: string; author: string }> = [];
  failComment = false;
  async getTask(taskId: string) {
    return {
      id: taskId,
      title: `Title ${taskId}`,
      status: TEST_STATUSES.active,
      assignees: [],
      labels: [],
      dependencies: [],
      description: "Do the thing",
      comments: [],
      acceptanceCriteria: [{ index: 1, text: "It works", checked: false }],
    } as never;
  }
  async setStatus(taskId: string, status: string) {
    this.statuses.push({ taskId, status });
    return { status: "applied" } as const;
  }
  async addComment(taskId: string, text: string, author: string) {
    if (this.failComment) throw new Error("comment failed");
    this.comments.push({ taskId, text, author });
    return { status: "applied" } as const;
  }
}

let home: string;
let repo: string;
let store: Store;
let project: Project;
let backlog: FakeBacklog;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "factory-engine-home-"));
  repo = await makeGitRepo("factory-engine-repo-");
  store = Store.open(join(home, "state.db"));
  project = store.upsertProject({ mainPath: repo, slug: "proj" });
  backlog = new FakeBacklog();
});

afterEach(async () => {
  store.close();
  await rm(home, { recursive: true, force: true });
  await rm(repo, { recursive: true, force: true });
});

function engine(runner: SessionRunner) {
  return new RunEngine({
    store,
    runner,
    factoryHome: home,
    factoryVersion: VERSION,
    budgets: budgetsSchema.parse({}),
    models: modelsSchema.parse({}),
    resolveProject: async () => ({ path: repo, config: testConfig(), backlog }),
  });
}

const queue = (taskId: string) =>
  store.createRun({ projectId: project.id, taskId, state: RUN_STATE.queued, factoryVersion: VERSION });

describe("RunEngine", () => {
  it("moves a queued run through claimed, worktree and implement to awaiting-human", async () => {
    const run = queue("TASK-1");
    const runner = new FakeRunner((input) => {
      // State and step row are persisted before the session starts.
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.implement);
      expect(store.getStep(input.stepId)!.state).toBe(STEP_STATE.running);
      return okResult();
    });
    const finished = await engine(runner).processNext();

    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(finished!.branch).toBe("factory/TASK-1-r1");
    expect(existsSync(finished!.worktreePath!)).toBe(true);
    expect(finished!.baseSha).toMatch(/^[0-9a-f]{40}$/);
    expect(runner.inputs[0]!.cwd).toBe(finished!.worktreePath);
    expect(runner.inputs[0]!.prompt).toContain("It works");
    expect(runner.inputs[0]!.prompt).toContain("Do the thing");

    const steps = store.listSteps(run.id);
    expect(steps.map((s) => [s.role, s.state])).toEqual([
      ["claim", "done"],
      ["worktree", "done"],
      ["implement", "done"],
    ]);
    const transitions = store
      .listEvents({ projectId: project.id })
      .reverse()
      .filter((e) => e.kind === "run.stateChanged")
      .map((e) => (e.payload as { to: string }).to);
    expect(transitions).toEqual(["claimed", "worktree", "implement", "awaiting-human"]);

    expect(backlog.statuses.map((s) => s.status)).toEqual([TEST_STATUSES.active, TEST_STATUSES.review]);
    expect(backlog.comments).toHaveLength(1);
    expect(backlog.comments[0]!.text).toBe(`executor: factory ${VERSION}\nrun: ${run.id}\nstarting: worktree`);
    // The ready status is the trigger; factory must never write it.
    expect(backlog.statuses.some((s) => s.status === TEST_STATUSES.ready)).toBe(false);
  });

  it("blocks the run and comments when the session throws", async () => {
    const run = queue("TASK-2");
    const finished = await engine(
      new FakeRunner(() => {
        throw new Error("boom");
      }),
    ).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(finished!.outcome).toBe("boom");
    const implement = store.listSteps(run.id).find((s) => s.role === "implement")!;
    expect(implement.state).toBe(STEP_STATE.failed);
    expect(implement.error).toBe("boom");
    expect(backlog.comments.at(-1)!.text).toContain("blocked: implement");
    expect(backlog.comments.at(-1)!.text).toContain("reason: boom");
    expect(backlog.statuses.map((s) => s.status)).toEqual([TEST_STATUSES.active]);
  });

  it.each([
    [{ exitSubtype: "error_max_turns", isError: true }, "max turns"],
    [{ exitSubtype: "error_max_budget_usd", isError: true }, "max budget"],
    [{ exitSubtype: "factory_wall_clock", limitHit: "wall_clock", isError: true }, "wall-clock"],
    [{ exitSubtype: "factory_max_turns", limitHit: "turns", isError: true }, "turn limit"],
  ] as const)("blocks on limit result %j", async (overrides, text) => {
    const run = queue("TASK-3");
    const finished = await engine(new FakeRunner(() => okResult(overrides as Partial<SessionResult>))).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(backlog.comments.at(-1)!.text).toContain(text);
    expect(backlog.statuses.map((s) => s.status)).not.toContain(TEST_STATUSES.review);
    expect(store.getRun(run.id)!.outcome).toContain(text);
  });

  it("blocks on a non-limit error result with its message", async () => {
    queue("TASK-4");
    const finished = await engine(
      new FakeRunner(() => okResult({ exitSubtype: "error_during_execution", isError: true, error: "crashed" })),
    ).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(backlog.comments.at(-1)!.text).toContain("reason: crashed");
  });

  it("blocks when the claim write fails", async () => {
    const run = queue("TASK-5");
    backlog.setStatus = async () => {
      throw new Error("backlog down");
    };
    const finished = await engine(new FakeRunner()).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(store.listSteps(run.id)).toHaveLength(1);
    expect(store.listSteps(run.id)[0]!.state).toBe(STEP_STATE.failed);
  });

  it("still blocks when the blocked comment cannot be written", async () => {
    queue("TASK-6");
    backlog.failComment = true;
    const finished = await engine(new FakeRunner()).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
  });

  it("reruns an interrupted implement step, resuming its session with a note", async () => {
    const run = queue("TASK-7");
    // Let a first pass create the worktree, then leave implement running as a crash would.
    const first = await engine(
      new FakeRunner(() => {
        throw new Error("placeholder");
      }),
    ).processNext();
    const stepId = store.listSteps(run.id).find((s) => s.role === "implement")!.id;
    store.updateRun(run.id, { state: RUN_STATE.implement, outcome: undefined });
    store.updateStep(stepId, { state: STEP_STATE.running, sessionId: "sess-prev", error: undefined });
    expect(first!.worktreePath).toBeTruthy();
    backlog.statuses = [];
    backlog.comments = [];

    const runner = new FakeRunner();
    const finished = await engine(runner).processNext();

    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(runner.inputs).toHaveLength(1);
    expect(runner.inputs[0]!.resumeSessionId).toBe("sess-prev");
    expect(runner.inputs[0]!.prompt).toContain("previous turn of this step was interrupted");
    const implement = store.listSteps(run.id).filter((s) => s.role === "implement");
    expect(implement.map((s) => s.state)).toEqual([STEP_STATE.interrupted, STEP_STATE.done]);
    // Claim and worktree are not repeated.
    expect(backlog.comments).toHaveLength(0);
    expect(store.listSteps(run.id).filter((s) => s.role === "worktree")).toHaveLength(1);
  });

  it("does not rerun a finished implement session when only the hand-off was cut short", async () => {
    const run = queue("TASK-9");
    await engine(new FakeRunner()).processNext();
    // As if factoryd stopped after the implement step finished but before awaiting-human.
    store.updateRun(run.id, { state: RUN_STATE.implement });
    backlog.statuses = [];

    const runner = new FakeRunner();
    const finished = await engine(runner).processNext();

    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(runner.inputs).toHaveLength(0);
    expect(backlog.statuses).toEqual([{ taskId: "TASK-9", status: TEST_STATUSES.review }]);
    expect(store.listSteps(run.id).filter((s) => s.role === "implement")).toHaveLength(1);
  });

  it("blocks a run whose implement step was interrupted too many times", async () => {
    const run = queue("TASK-8");
    await engine(new FakeRunner(() => okResult({ isError: true, error: "x" }))).processNext();
    const stepId = store.listSteps(run.id).find((s) => s.role === "implement")!.id;
    for (let i = 1; i < MAX_STEP_ATTEMPTS; i++) {
      store.createStep({ runId: run.id, role: "implement", state: STEP_STATE.interrupted });
    }
    store.updateStep(stepId, { state: STEP_STATE.interrupted });
    store.updateRun(run.id, { state: RUN_STATE.implement });
    const runner = new FakeRunner();
    const finished = await engine(runner).processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(runner.inputs).toHaveLength(0);
    expect(backlog.comments.at(-1)!.text).toContain("not rerunning");
  });

  it("processes queued runs one at a time, oldest first, and resumes mid-flight runs before queued ones", async () => {
    const a = queue("TASK-10");
    const b = queue("TASK-11");
    const c = queue("TASK-12");
    const order: string[] = [];
    const runner = new FakeRunner((input) => {
      order.push(input.taskId);
      return okResult();
    });
    const eng = engine(runner);
    eng.start();
    await eng.idle();
    await eng.stop();
    expect(order).toEqual(["TASK-10", "TASK-11", "TASK-12"]);
    expect(runner.maxActive).toBe(1);
    for (const r of [a, b, c]) expect(store.getRun(r.id)!.state).toBe(RUN_STATE.awaitingHuman);
    expect(await eng.processNext()).toBeNull();
  });

  it("kick() processes a run queued after start", async () => {
    const runner = new FakeRunner();
    const eng = engine(runner);
    eng.start();
    await eng.idle();
    const run = queue("TASK-13");
    eng.kick();
    await eng.idle();
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.awaitingHuman);
    await eng.stop();
  });

  it("blocks when the run budget is already spent", async () => {
    const run = queue("TASK-14");
    const eng = engine(new FakeRunner(() => okResult({ costUsd: 20 })));
    // First pass records cost on the step, as the real runner does.
    const runner = new FakeRunner((input) => {
      store.updateStep(input.stepId, { costUsd: 20 });
      return okResult();
    });
    await engine(runner).processNext();
    const spent = store.listSteps(run.id).find((s) => s.role === "implement")!;
    store.updateStep(spent.id, { state: STEP_STATE.interrupted });
    store.updateRun(run.id, { state: RUN_STATE.implement });
    const finished = await eng.processNext();
    expect(finished!.state).toBe(RUN_STATE.blocked);
    expect(backlog.comments.at(-1)!.text).toContain("budget");
  });
});
