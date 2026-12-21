import { submitVerifyOutput } from "./submit-test-helper.js";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { budgetsSchema, modelsSchema } from "../config/schema.js";
import { FACTORY_ABORTED_SUBTYPE, type SessionResult, type SessionRunInput, type SessionRunner } from "../runner/types.js";
import { Store, type Project } from "../store/index.js";
import { commitDriveGuidance, makeGitRepo, testConfig, TEST_STATUSES } from "../watcher/test-helpers.js";
import { RUN_STATE, STEP_STATE } from "./constants.js";
import { RunEngine, type EngineBacklog } from "./engine.js";

const VERSION = "v-test";
const POLL_MS = 5;
const WAIT_MS = 15000;

function okResult(overrides: Partial<SessionResult> = {}): SessionResult {
  return { sessionId: "s", exitSubtype: "success", limitHit: null, isError: false, error: null, resultText: "done", turns: 1, costUsd: 0.1, ...overrides };
}

const BY_STEP: Record<string, SessionResult> = {
  verify: okResult({ output: { ok: true, value: { writeUp: "verified", driveGuidance: { found: true, source: "CLAUDE.md" }, walkthrough: [], decisions: [], criteria: [], checks: [] } } }),
  review: okResult({ output: { ok: true, value: { review: "fine", blocking: false, summary: "ok" } } }),
};

/** Holds every implement session open until the test releases it or aborts the run. */
class GatedRunner implements SessionRunner {
  /** Run ids whose implement session is open, with the signal the engine gave it. */
  readonly open = new Map<number, AbortSignal | undefined>();
  private readonly releases = new Map<number, () => void>();
  constructor(private readonly runIdOf: (stepId: number) => number) {}

  async run<T>(input: SessionRunInput<T>): Promise<SessionResult<T>> {
    const other = BY_STEP[input.step];
    if (other) {
      await submitVerifyOutput(input as SessionRunInput, other);
      return other as SessionResult<T>;
    }
    const runId = this.runIdOf(input.stepId);
    this.open.set(runId, input.signal);
    await new Promise<void>((resolve) => {
      this.releases.set(runId, resolve);
      input.signal?.addEventListener("abort", () => resolve(), { once: true });
    });
    this.open.delete(runId);
    if (input.signal?.aborted) return okResult({ exitSubtype: FACTORY_ABORTED_SUBTYPE, isError: true }) as SessionResult<T>;
    return okResult() as SessionResult<T>;
  }

  release(runId: number): void {
    this.releases.get(runId)?.();
  }
}

class FakeBacklog implements EngineBacklog {
  async createTask(): Promise<{ id: string }> { throw new Error("createTask is not expected in this test"); }
  async mergePlan() { return { status: "applied" } as const; }
  async editCriteria() { return { status: "applied" } as const; }
  async appendNotes() { return { status: "applied" } as const; }
  async setFinalSummary() { return { status: "applied" } as const; }
  async checkItems() { return { status: "applied" } as const; }
  async setLabels() { return { status: "applied" } as const; }
  async setStatus() { return { status: "applied" } as const; }
  async addComment() { return { status: "applied" } as const; }
  async listTasks() { return [] as never; }
  async getTask(taskId: string) {
    return {
      id: taskId, title: taskId, status: TEST_STATUSES.active, assignees: [], labels: [], dependencies: [], description: "d",
      comments: [], acceptanceCriteria: [], definitionOfDone: [], references: [], implementationPlan: null,
    } as never;
  }
}

let home: string;
let store: Store;
let repos: string[];
let projects: Project[];
let projectLimits: Map<number, number>;
let globalLimit: number;
let runner: GatedRunner;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "factory-conc-home-"));
  store = Store.open(join(home, "state.db"));
  repos = [];
  projects = [];
  projectLimits = new Map();
  globalLimit = 3;
  runner = new GatedRunner((stepId) => store.getStep(stepId)!.runId);
  for (const slug of ["alpha", "beta", "gamma"]) {
    const repo = await makeGitRepo(`factory-conc-${slug}-`);
    await commitDriveGuidance(repo);
    repos.push(repo);
    projects.push(store.upsertProject({ mainPath: repo, slug }));
  }
});

afterEach(async () => {
  store.close();
  await rm(home, { recursive: true, force: true });
  for (const repo of repos) await rm(repo, { recursive: true, force: true });
});

function newEngine(): RunEngine {
  return new RunEngine({
    env: process.env,
    webPort: () => 4321,
    store,
    runner,
    factoryHome: home,
    factoryVersion: VERSION,
    budgets: budgetsSchema.parse({}),
    models: modelsSchema.parse({}),
    concurrencyLimit: () => globalLimit,
    resolveProject: async (project) => ({
      path: project.mainPath,
      config: testConfig({ concurrencyLimit: projectLimits.get(project.id) ?? 1 }),
      backlogDir: "backlog",
      backlog: new FakeBacklog(),
    }),
  });
}

/** A queued run that factory had already claimed, so the engine runs no plan step. */
const queue = (projectIndex: number, taskId: string) => {
  const run = store.createRun({ projectId: projects[projectIndex]!.id, taskId, state: RUN_STATE.queued, factoryVersion: VERSION });
  store.createStep({ runId: run.id, role: "claim", state: STEP_STATE.done, startedAt: Date.now() });
  return run;
};

async function until(check: () => boolean, what: string): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!check()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

const state = (id: number) => store.getRun(id)!.state;

describe("RunEngine concurrency", () => {
  it("starts a queued run of another project while a run is in flight, and keeps a same-project run queued", async () => {
    const a1 = queue(0, "TASK-1");
    const a2 = queue(0, "TASK-2");
    const b1 = queue(1, "TASK-1");
    const engine = newEngine();
    engine.start();
    await until(() => runner.open.has(a1.id) && runner.open.has(b1.id), "a run in each project");
    expect(state(a1.id)).toBe(RUN_STATE.implement);
    expect(state(b1.id)).toBe(RUN_STATE.implement);
    expect(state(a2.id)).toBe(RUN_STATE.queued);

    runner.release(a1.id);
    await until(() => runner.open.has(a2.id), "the second alpha run after the first finished");
    expect(state(a1.id)).toBe(RUN_STATE.awaitingHuman);
    runner.release(a2.id);
    runner.release(b1.id);
    await until(() => [a2, b1].every((r) => state(r.id) === RUN_STATE.awaitingHuman), "all runs awaiting-human");
    await engine.stop();
  });

  it("caps runs in flight at the global limit and starts the waiting run when one finishes", async () => {
    globalLimit = 2;
    const runs = [queue(0, "TASK-1"), queue(1, "TASK-1"), queue(2, "TASK-1")];
    const engine = newEngine();
    engine.start();
    await until(() => runner.open.size === 2, "two runs in flight");
    await new Promise((r) => setTimeout(r, 100));
    expect(runner.open.size).toBe(2);
    expect(state(runs[2]!.id)).toBe(RUN_STATE.queued);
    runner.release(runs[0]!.id);
    await until(() => runner.open.has(runs[2]!.id), "the third run after a slot freed");
    runner.release(runs[1]!.id);
    runner.release(runs[2]!.id);
    await until(() => runs.every((r) => state(r.id) === RUN_STATE.awaitingHuman), "all runs awaiting-human");
    await engine.stop();
  });

  it("runs several runs of one project at once when the project limit allows", async () => {
    projectLimits.set(projects[0]!.id, 2);
    const runs = [queue(0, "TASK-1"), queue(0, "TASK-2"), queue(0, "TASK-3")];
    const engine = newEngine();
    engine.start();
    await until(() => runner.open.size === 2, "two runs of one project in flight");
    await new Promise((r) => setTimeout(r, 100));
    expect(runner.open.size).toBe(2);
    expect(state(runs[2]!.id)).toBe(RUN_STATE.queued);
    await engine.stop();
  });

  it("starts a run queued while others are in flight without waiting for them", async () => {
    const a1 = queue(0, "TASK-1");
    const engine = newEngine();
    engine.start();
    await until(() => runner.open.has(a1.id), "the first run");
    const b1 = queue(1, "TASK-1");
    engine.kick();
    await until(() => runner.open.has(b1.id), "the run queued later");
    await engine.stop();
  });

  it("gives each run its own abort signal; stop interrupts all of them and a restart resumes them all", async () => {
    const a1 = queue(0, "TASK-1");
    const b1 = queue(1, "TASK-1");
    const engine = newEngine();
    engine.start();
    await until(() => runner.open.has(a1.id) && runner.open.has(b1.id), "a run in each project");
    const signals = [runner.open.get(a1.id), runner.open.get(b1.id)];
    expect(signals[0]).toBeDefined();
    expect(signals[0]).not.toBe(signals[1]);
    expect(signals.every((s) => s?.aborted === false)).toBe(true);

    await engine.stop();
    expect(signals.every((s) => s?.aborted === true)).toBe(true);
    for (const run of [a1, b1]) {
      expect(state(run.id)).toBe(RUN_STATE.implement);
      const implement = store.listSteps(run.id).find((s) => s.role === "implement")!;
      expect(implement.state).toBe(STEP_STATE.interrupted);
    }

    const second = newEngine();
    second.start();
    await until(() => runner.open.has(a1.id) && runner.open.has(b1.id), "both runs resumed");
    runner.release(a1.id);
    runner.release(b1.id);
    await until(() => [a1, b1].every((r) => state(r.id) === RUN_STATE.awaitingHuman), "both resumed runs awaiting-human");
    await second.stop();
  });

  it("resumes every mid-flight run after a restart even when they exceed the limits", async () => {
    const a1 = queue(0, "TASK-1");
    const a2 = queue(0, "TASK-2");
    store.updateRun(a1.id, { state: RUN_STATE.implement });
    store.updateRun(a2.id, { state: RUN_STATE.implement });
    const engine = newEngine();
    engine.start();
    await until(() => runner.open.has(a1.id) && runner.open.has(a2.id), "both runs resumed");
    await engine.stop();
  });

  it("gives a run resumed by a reply the next free slot instead of running it next to a full project", async () => {
    const a1 = queue(0, "TASK-1");
    const a2 = queue(0, "TASK-2");
    store.updateRun(a2.id, { state: RUN_STATE.awaitingHuman });
    const engine = newEngine();
    engine.start();
    await until(() => runner.open.has(a1.id), "the first run");
    store.updateRun(a2.id, { state: RUN_STATE.implement });
    engine.kick();
    await new Promise((r) => setTimeout(r, 150));
    expect(runner.open.has(a2.id)).toBe(false);
    runner.release(a1.id);
    await until(() => runner.open.has(a2.id), "the resumed run after the slot freed");
    runner.release(a2.id);
    await engine.stop();
  });

  it("drops the restart override after the first pass even when that pass starts nothing", async () => {
    const a1 = queue(0, "TASK-1");
    const a2 = queue(0, "TASK-2");
    store.updateRun(a1.id, { state: RUN_STATE.awaitingHuman });
    store.updateRun(a2.id, { state: RUN_STATE.awaitingHuman });
    const engine = newEngine();
    engine.start();
    await engine.idle();
    store.updateRun(a1.id, { state: RUN_STATE.implement });
    store.updateRun(a2.id, { state: RUN_STATE.implement });
    engine.kick();
    await until(() => runner.open.size > 0, "one resumed run");
    await new Promise((r) => setTimeout(r, 150));
    expect(runner.open.size).toBe(1);
    const first = [...runner.open.keys()][0]!;
    const second = first === a1.id ? a2.id : a1.id;
    runner.release(first);
    await until(() => runner.open.has(second), "the other run after the slot freed");
    runner.release(second);
    await engine.stop();
  });

  it("does not count awaiting-human or blocked runs against the limits", async () => {
    const waiting = queue(0, "TASK-1");
    const blocked = queue(0, "TASK-2");
    store.updateRun(waiting.id, { state: RUN_STATE.awaitingHuman });
    store.updateRun(blocked.id, { state: RUN_STATE.blocked });
    const next = queue(0, "TASK-3");
    const engine = newEngine();
    engine.start();
    await until(() => runner.open.has(next.id), "the queued run");
    await engine.stop();
  });
});
