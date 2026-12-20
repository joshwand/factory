import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { budgetsSchema, modelsSchema } from "../config/schema.js";
import { createRunWorktree } from "../git/worktrees.js";
import type { SessionResult, SessionRunInput, SessionRunner } from "../runner/types.js";
import { Store, type Project } from "../store/index.js";
import { commitDriveGuidance, makeGitRepo, testConfig, TEST_STATUSES } from "../watcher/test-helpers.js";
import { MAX_STEP_ATTEMPTS, RESUME_ERROR_CODE, RUN_STATE, STEP_STATE } from "./constants.js";
import { submitVerifyOutput } from "./submit-test-helper.js";
import { ResumeError, RunEngine, type EngineBacklog, type RunEngineOptions } from "./engine.js";

const VERSION = "v-test";
const ACTOR = "web";
const DEFAULT_TURNS = budgetsSchema.parse({}).perStepTurns;
const DEFAULT_MINUTES = budgetsSchema.parse({}).perStepMinutes;
const MS_PER_MINUTE = 60_000;

const ok = (overrides: Partial<SessionResult> = {}): SessionResult => ({
  sessionId: "sess-1",
  exitSubtype: "success",
  limitHit: null,
  isError: false,
  error: null,
  resultText: "done",
  turns: 3,
  costUsd: 0.5,
  ...overrides,
});
const verifyOk = (): SessionResult =>
  ok({ sessionId: "sess-verify-ok", output: { ok: true, value: { writeUp: "verified", driveGuidance: { found: true, source: "CLAUDE.md" }, walkthrough: [], decisions: [], criteria: [], checks: [] } } });
const reviewOk = (): SessionResult =>
  ok({ sessionId: "sess-review-ok", output: { ok: true, value: { review: "fine", blocking: false, summary: "ok" } } });

type Behavior = (input: SessionRunInput, call: number) => SessionResult;

/** A runner whose sessions per step role follow the given behaviors and record their inputs. */
class ScriptedRunner implements SessionRunner {
  inputs: { implement: SessionRunInput[]; fix: SessionRunInput[]; verify: SessionRunInput[]; review: SessionRunInput[] } = {
    implement: [],
    fix: [],
    verify: [],
    review: [],
  };
  constructor(private behaviors: Partial<Record<string, Behavior>> = {}) {}
  async run<T>(input: SessionRunInput<T>): Promise<SessionResult<T>> {
    const list = this.inputs[input.step as keyof ScriptedRunner["inputs"]];
    list.push(input as SessionRunInput);
    const defaults: Record<string, Behavior> = { implement: () => ok({ sessionId: "sess-impl" }), verify: verifyOk, review: reviewOk, fix: () => ok() };
    const result = (this.behaviors[input.step] ?? defaults[input.step]!)(input as SessionRunInput, list.length);
    await submitVerifyOutput(input as SessionRunInput, result);
    store.recordSessionMetrics(input.stepId, { sessionId: result.sessionId, exitSubtype: result.exitSubtype, costUsd: result.costUsd });
    return result as SessionResult<T>;
  }
}

/** Stops a session on the given exit subtype, with the session id the resume must pick up again. */
const stopped =
  (exitSubtype: string, sessionId: string): Behavior =>
  () =>
    ok({
      sessionId,
      exitSubtype,
      isError: true,
      error: null,
      limitHit: exitSubtype === "factory_max_turns" ? "turns" : exitSubtype === "factory_wall_clock" ? "wall_clock" : null,
    });

class FakeBacklog {
  comments: string[] = [];
  async addComment(_taskId: string, text: string) {
    this.comments.push(text);
    return { status: "applied" } as const;
  }
  async setStatus() {
    return { status: "applied" } as const;
  }
  async appendNotes() {
    return { status: "applied" } as const;
  }
  async setFinalSummary() {
    return { status: "applied" } as const;
  }
  async checkItems() {
    return { status: "applied" } as const;
  }
  async listTasks() {
    return [] as never;
  }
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
      definitionOfDone: [],
      references: [],
      implementationPlan: null,
    } as never;
  }
}

let home: string;
let repo: string;
let store: Store;
let project: Project;
let backlog: FakeBacklog;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "factory-resume-home-"));
  repo = await makeGitRepo("factory-resume-repo-");
  await commitDriveGuidance(repo);
  store = Store.open(join(home, "state.db"));
  project = store.upsertProject({ mainPath: repo, slug: "proj" });
  backlog = new FakeBacklog();
});

afterEach(async () => {
  store.close();
  await rm(home, { recursive: true, force: true });
  await rm(repo, { recursive: true, force: true });
});

function engine(runner: SessionRunner, config: Record<string, unknown> = {}, extra: Partial<RunEngineOptions> = {}) {
  return new RunEngine({
    ...extra,
    env: process.env,
    webPort: () => 1,
    store,
    runner,
    factoryHome: home,
    factoryVersion: VERSION,
    budgets: budgetsSchema.parse({}),
    models: modelsSchema.parse({}),
    resolveProject: async () => ({ path: repo, config: testConfig(config), backlogDir: "backlog", backlog: backlog as unknown as EngineBacklog }),
  });
}

/** A queued run that factory had already claimed, so the engine runs no plan step. */
const queue = (taskId: string) => {
  const run = store.createRun({ projectId: project.id, taskId, state: RUN_STATE.queued, factoryVersion: VERSION });
  store.createStep({ runId: run.id, role: "claim", state: STEP_STATE.done, startedAt: Date.now() });
  return run;
};
const steps = (runId: number, role: string) => store.listSteps(runId).filter((s) => s.role === role);
const codeOf = async (promise: Promise<unknown>) => {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ResumeError);
  return (err as ResumeError).code;
};

describe("resumeRun", () => {
  it("resumes a run blocked in verify in its worktree, keeping the finished steps and giving the limit to that step only", async () => {
    const run = queue("TASK-1");
    const runner = new ScriptedRunner({ verify: (input, call) => (call === 1 ? stopped("error_max_turns", "sess-verify-1")(input, call) : verifyOk()) });
    const eng = engine(runner);
    const blocked = await eng.processNext();
    expect(blocked!.state).toBe(RUN_STATE.blocked);
    const { worktreePath, branch, baseSha } = blocked!;

    const resume = await eng.resumeRun(run.id, ACTOR, { turns: 250, minutes: 90 });
    expect(store.getRun(run.id)!.state).toBe(RUN_STATE.verify);
    expect(store.getRun(run.id)!.outcome).toBeNull();
    const finished = await eng.processNext();

    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(finished).toMatchObject({ worktreePath, branch, baseSha });
    expect(existsSync(worktreePath!)).toBe(true);
    expect(runner.inputs.implement).toHaveLength(1);
    for (const role of ["claim", "worktree", "prepare", "implement", "sync"]) expect(steps(run.id, role)).toHaveLength(1);
    expect(runner.inputs.verify).toHaveLength(2);
    const second = runner.inputs.verify[1]!;
    expect(second.resumeSessionId).toBe("sess-verify-1");
    expect(second.prompt).toContain("stopped by the turn limit");
    expect(second.limits).toMatchObject({ maxTurns: 250, wallClockMs: 90 * MS_PER_MINUTE });
    // The following review step is back on the configured limits.
    expect(runner.inputs.review[0]!.limits).toMatchObject({ maxTurns: DEFAULT_TURNS, wallClockMs: DEFAULT_MINUTES * MS_PER_MINUTE });
    expect(resume).toMatchObject({ runId: run.id, role: "verify", actor: ACTOR, turns: 250, minutes: 90, budgetUsd: null });
    expect(steps(run.id, "verify").map((s) => s.resumeId)).toEqual([null, resume.id]);
    expect(store.pendingResume(run.id)).toBeUndefined();
    expect(backlog.comments.at(-1)).toContain(`resumed by: ${ACTOR}\nfrom step: verify\nlimits: 250 turns, 90 minutes`);
  });

  it.each([
    ["error_max_turns", "turn limit"],
    ["factory_max_turns", "turn limit"],
    ["factory_wall_clock", "time limit"],
    ["error_max_budget_usd", "budget limit"],
  ])("resumes the implement session after %s with a note naming the %s", async (subtype, limitName) => {
    const run = queue("TASK-2");
    const runner = new ScriptedRunner({ implement: (input, call) => (call === 1 ? stopped(subtype, "sess-impl-1")(input, call) : ok({ sessionId: "sess-impl-1" })) });
    const eng = engine(runner);
    expect((await eng.processNext())!.state).toBe(RUN_STATE.blocked);
    await eng.resumeRun(run.id, ACTOR);
    expect((await eng.processNext())!.state).toBe(RUN_STATE.awaitingHuman);
    const second = runner.inputs.implement[1]!;
    expect(second.resumeSessionId).toBe("sess-impl-1");
    expect(second.prompt).toContain(`stopped by the ${limitName}`);
    expect(second.limits).toMatchObject({ maxTurns: DEFAULT_TURNS });
    expect(steps(run.id, "claim")).toHaveLength(1);
  });

  it("resumes the session of a step that blocked for another reason with a generic note", async () => {
    const run = queue("TASK-3");
    const runner = new ScriptedRunner({
      implement: (_input, call) => (call === 1 ? ok({ sessionId: "sess-impl-1", exitSubtype: "error_during_execution", isError: true, error: "network down" }) : ok()),
    });
    const eng = engine(runner);
    await eng.processNext();
    await eng.resumeRun(run.id, ACTOR);
    await eng.processNext();
    const second = runner.inputs.implement[1]!;
    expect(second.resumeSessionId).toBe("sess-impl-1");
    expect(second.prompt).toContain("stopped before you finished (network down)");
    expect(second.prompt).not.toContain("turn limit");
  });

  it("raises the run budget by the amount given and keeps the turn and time limits", async () => {
    const run = queue("TASK-4");
    const runner = new ScriptedRunner({ implement: (input, call) => (call === 1 ? stopped("error_max_budget_usd", "sess-impl-1")(input, call) : ok()) });
    const eng = engine(runner, { budgets: { perRunUsd: 0.4 } });
    const blocked = await eng.processNext();
    expect(blocked!.outcome).toContain("budget limit");
    // The run budget is already spent, so a plain resume blocks again with the same reason.
    await eng.resumeRun(run.id, ACTOR);
    expect((await eng.processNext())!.outcome).toBe("run budget of $0.4 is spent");
    expect(runner.inputs.implement).toHaveLength(1);

    const resume = await eng.resumeRun(run.id, "cli", { budgetUsd: 3 });
    expect(store.getRun(run.id)!.budgetExtraUsd).toBe(3);
    expect((await eng.processNext())!.state).toBe(RUN_STATE.awaitingHuman);
    const second = runner.inputs.implement[1]!;
    expect(second.limits.maxBudgetUsd).toBeCloseTo(0.4 + 3 - 0.5, 5);
    expect(second.limits).toMatchObject({ maxTurns: DEFAULT_TURNS, wallClockMs: DEFAULT_MINUTES * MS_PER_MINUTE });
    expect(resume).toMatchObject({ actor: "cli", budgetUsd: 3, turns: null, minutes: null });
    expect(store.listResumes(run.id).map((r) => [r.actor, r.budgetUsd])).toEqual([
      [ACTOR, null],
      ["cli", 3],
    ]);
    // Later steps see the raised run budget too.
    expect(runner.inputs.verify[0]!.limits.maxBudgetUsd).toBeGreaterThan(2);
  });

  it("lets a step interrupted too often be resumed again", async () => {
    const run = queue("TASK-5");
    const runner = new ScriptedRunner({ implement: (input, call) => (call <= MAX_STEP_ATTEMPTS ? stopped("error_max_turns", "sess-impl-1")(input, call) : ok()) });
    const eng = engine(runner);
    for (let i = 0; i < MAX_STEP_ATTEMPTS; i++) {
      await eng.processNext();
      await eng.resumeRun(run.id, ACTOR);
    }
    expect(steps(run.id, "implement").every((s) => s.state === STEP_STATE.failed || s.state === STEP_STATE.running)).toBe(true);
    expect((await eng.processNext())!.state).toBe(RUN_STATE.awaitingHuman);
  });

  it("resumes a run whose worktree step crashed after creating the branch", async () => {
    const run = queue("TASK-6");
    let crash = true;
    const eng = engine(new ScriptedRunner(), {}, {
      createWorktree: async (options) => {
        const created = await createRunWorktree(options);
        if (crash) throw new Error("crashed before recording the worktree");
        return created;
      },
    });
    const blocked = await eng.processNext();
    expect(blocked!.state).toBe(RUN_STATE.blocked);
    expect(blocked!.worktreePath).toBeNull();
    crash = false;
    // The branch and the linked worktree from the failed attempt are still there.
    await eng.resumeRun(run.id, ACTOR);
    const finished = await eng.processNext();
    expect(finished!.state).toBe(RUN_STATE.awaitingHuman);
    expect(finished!.branch).toBe("factory/TASK-6-r1");
    expect(existsSync(finished!.worktreePath!)).toBe(true);
    expect(finished!.baseSha).toMatch(/^[0-9a-f]{40}$/);
  });

  describe("refusals", () => {
    it("refuses a missing run, a run that is not blocked and a stopping engine, changing nothing", async () => {
      const run = queue("TASK-7");
      const eng = engine(new ScriptedRunner());
      expect(await codeOf(eng.resumeRun(9999, ACTOR))).toBe(RESUME_ERROR_CODE.notFound);
      expect(await codeOf(eng.resumeRun(run.id, ACTOR))).toBe(RESUME_ERROR_CODE.notBlocked);
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.queued);
      await eng.stop();
      expect(await codeOf(eng.resumeRun(run.id, ACTOR))).toBe(RESUME_ERROR_CODE.stopping);
      expect(store.listResumes(run.id)).toEqual([]);
    });

    it("refuses a blocked run with no recorded blocked step", async () => {
      const run = store.createRun({ projectId: project.id, taskId: "TASK-8", state: RUN_STATE.blocked, factoryVersion: VERSION });
      expect(await codeOf(engine(new ScriptedRunner()).resumeRun(run.id, ACTOR))).toBe(RESUME_ERROR_CODE.notResumable);
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.blocked);
    });

    it.each([
      [{ turns: 0 }],
      [{ turns: -5 }],
      [{ turns: 1.5 }],
      [{ turns: Number.NaN }],
      [{ minutes: 0 }],
      [{ minutes: Number.POSITIVE_INFINITY }],
      [{ budgetUsd: -1 }],
      [{ budgetUsd: 1e9 }],
      [{ turns: 10_000_000 }],
    ])("refuses the invalid limits %j and leaves the run blocked", async (limits) => {
      const run = queue("TASK-9");
      const eng = engine(new ScriptedRunner({ implement: stopped("error_max_turns", "s") }));
      await eng.processNext();
      expect(await codeOf(eng.resumeRun(run.id, ACTOR, limits))).toBe(RESUME_ERROR_CODE.invalidLimit);
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.blocked);
      expect(store.listResumes(run.id)).toEqual([]);
    });

    it("refuses turns and minutes for a step that runs no agent session", async () => {
      const run = queue("TASK-10");
      const eng = engine(new ScriptedRunner(), {}, {
        createWorktree: async () => {
          throw new Error("no worktree");
        },
      });
      await eng.processNext();
      expect(await codeOf(eng.resumeRun(run.id, ACTOR, { turns: 10 }))).toBe(RESUME_ERROR_CODE.invalidLimit);
      await eng.resumeRun(run.id, ACTOR, { budgetUsd: 1 });
      expect(store.getRun(run.id)!.state).toBe(RUN_STATE.worktree);
    });
  });
});

describe("resume limits do not leak", () => {
  it("does not apply an old resume that never started a step to a later step of the same role in a later round", async () => {
    const run = queue("TASK-20");
    const runner = new ScriptedRunner({
      review: (_input, call) => (call === 1 ? ok({ sessionId: "sess-r", output: { ok: true, value: { review: "x", blocking: true, summary: "fix it" } } }) : reviewOk()),
    });
    const eng = engine(runner, { budgets: { perRunUsd: 0.4 }, review: { maxFixRounds: 2 } });
    expect((await eng.processNext())!.state).toBe(RUN_STATE.blocked);
    // Resume A blocks on the spent budget before any step exists.
    const a = await eng.resumeRun(run.id, ACTOR, { turns: 500 });
    expect((await eng.processNext())!.state).toBe(RUN_STATE.blocked);
    expect(steps(run.id, "verify")).toEqual([]);
    const b = await eng.resumeRun(run.id, ACTOR, { budgetUsd: 20 });
    await eng.processNext();
    expect(steps(run.id, "verify")[0]!.resumeId).toBe(b.id);
    expect(store.getRun(run.id)!.round).toBeGreaterThan(1);
    // The round-2 verify must run on configured limits.
    expect(store.pendingResume(run.id)).toBeUndefined();
    for (const v of runner.inputs.verify.slice(1)) expect(v.limits.maxTurns).not.toBe(500);
    expect(store.listSteps(run.id).filter((s) => s.resumeId === a.id)).toEqual([]);
  });

  it("keeps a resume's limits when its step is interrupted and rerun", async () => {
    const run = queue("TASK-21");
    const runner = new ScriptedRunner({ implement: (input, call) => (call === 1 ? stopped("error_max_turns", "s1")(input, call) : ok()) });
    const eng = engine(runner);
    await eng.processNext();
    const r = await eng.resumeRun(run.id, ACTOR, { turns: 400 });
    const resumed = await eng.processNext();
    expect(resumed!.state).toBe(RUN_STATE.awaitingHuman);
    // Simulate a restart cutting the resumed step short, then rerun.
    const stepRow = steps(run.id, "implement").at(-1)!;
    store.updateStep(stepRow.id, { state: STEP_STATE.interrupted });
    store.updateRun(run.id, { state: RUN_STATE.implement });
    await eng.processNext();
    expect(runner.inputs.implement.at(-1)!.limits.maxTurns).toBe(400);
    expect(steps(run.id, "implement").at(-1)!.resumeId).toBe(r.id);
  });
});
