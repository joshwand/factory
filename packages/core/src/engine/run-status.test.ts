import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Store, type Project, type Run } from "../store/index.js";
import {
  ABORT_DECISION_PREFIX,
  ENGINE_EVENT,
  MERGE_REFUSAL,
  RUN_STATE,
  RUN_STATE_KIND,
  RUN_STATUS_KIND,
  STEP_ROLE,
  STEP_STATE,
  abortActorOf,
  abortDecisionComment,
} from "./constants.js";
import { computeRunStatus } from "./run-status.js";

let home: string;
let store: Store;
let project: Project;
let clock = 0;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "factory-status-"));
  clock = 1_000;
  store = Store.open(join(home, "state.db"), () => clock);
  project = store.upsertProject({ mainPath: home, slug: "proj" });
});

afterEach(async () => {
  store.close();
  await rm(home, { recursive: true, force: true });
});

const newRun = (state: string): Run => store.createRun({ projectId: project.id, taskId: "TASK-1", state, factoryVersion: "v" });
const event = (kind: string, payload: object, at: number) => {
  clock = at;
  store.appendEvent({ projectId: project.id, taskId: "TASK-1", kind, payload });
};
const enter = (run: Run, to: string, at: number) => {
  event(ENGINE_EVENT.stateChanged, { runId: run.id, from: run.state, to }, at);
  store.updateRun(run.id, { state: to });
  return store.getRun(run.id)!;
};
const status = (run: Run, options?: Parameters<typeof computeRunStatus>[2]) => computeRunStatus(store, store.getRun(run.id)!, options);
const refusedMerge = (run: Run) => {
  const step = store.createStep({ runId: run.id, role: STEP_ROLE.merge, state: STEP_STATE.done });
  store.saveStepOutput(step.id, { status: "refused", reason: MERGE_REFUSAL.testsFailed, detail: "x" });
};

describe("computeRunStatus", () => {
  it("maps every run state except awaiting-human to its kind", () => {
    for (const state of Object.values(RUN_STATE)) {
      if (state === RUN_STATE.awaitingHuman) continue;
      const run = newRun(state);
      expect(status(run).kind, state).toBe(RUN_STATE_KIND[state]);
    }
  });

  it("gives a queued run no fields", () => {
    expect(status(newRun(RUN_STATE.queued))).toEqual({ kind: "queued" });
  });

  it("reports the running step of a working run, and the latest step when none is running", () => {
    const run = newRun(RUN_STATE.implement);
    const done = store.createStep({ runId: run.id, role: STEP_ROLE.plan, state: STEP_STATE.done, startedAt: 10 });
    const running = store.createStep({ runId: run.id, role: STEP_ROLE.implement, state: STEP_STATE.running, startedAt: 500 });
    expect(status(run)).toEqual({ kind: "working", role: "implement", step: running.ordinal, startedAt: 500 });
    store.updateStep(running.id, { state: STEP_STATE.done });
    expect(status(run)).toEqual({ kind: "working", role: "implement", step: running.ordinal, startedAt: 500 });
    expect(done.ordinal).toBeLessThan(running.ordinal);
  });

  it("reports when a plan or review wait began", () => {
    const run = newRun(RUN_STATE.plan);
    enter(run, RUN_STATE.awaitingPlan, 2_000);
    expect(status(run)).toEqual({ kind: "awaiting-plan", since: 2_000 });
    const next = newRun(RUN_STATE.verify);
    enter(next, RUN_STATE.awaitingHuman, 3_000);
    expect(status(next)).toEqual({ kind: "ready", since: 3_000 });
  });

  it("uses the newest entry into the current state", () => {
    const run = newRun(RUN_STATE.review);
    let current = enter(run, RUN_STATE.awaitingHuman, 2_000);
    current = enter(current, RUN_STATE.fix, 3_000);
    enter(current, RUN_STATE.awaitingHuman, 4_000);
    expect(status(run)).toEqual({ kind: "ready", since: 4_000 });
  });

  it("reports a question with the asking step's role", () => {
    const run = newRun(RUN_STATE.implement);
    const step = store.createStep({ runId: run.id, role: STEP_ROLE.implement, state: STEP_STATE.asked });
    clock = 5_000;
    store.addQuestion({ runId: run.id, stepId: step.id, question: "which?" });
    enter(run, RUN_STATE.awaitingHuman, 5_000);
    expect(status(run)).toEqual({ kind: "question", role: "implement", askedAt: 5_000 });
  });

  it("puts a question ahead of a merge refusal", () => {
    const run = newRun(RUN_STATE.implement);
    refusedMerge(run);
    const step = store.createStep({ runId: run.id, role: STEP_ROLE.verify, state: STEP_STATE.asked });
    store.addQuestion({ runId: run.id, stepId: step.id, question: "q" });
    enter(run, RUN_STATE.awaitingHuman, 5_000);
    expect(status(run).kind).toBe("question");
  });

  it("reports a refused merge of the current round with its reason", () => {
    const run = newRun(RUN_STATE.merging);
    refusedMerge(run);
    enter(run, RUN_STATE.awaitingHuman, 6_000);
    expect(status(run)).toEqual({ kind: "merge-refused", reason: MERGE_REFUSAL.testsFailed, since: 6_000 });
  });

  it("ignores a merge refusal from an earlier round", () => {
    const run = newRun(RUN_STATE.merging);
    refusedMerge(run);
    store.updateRun(run.id, { round: 2 });
    enter(run, RUN_STATE.awaitingHuman, 7_000);
    expect(status(run)).toEqual({ kind: "ready", since: 7_000 });
  });

  it("gives review-blocks only when the fix round limit input is supplied", () => {
    const run = newRun(RUN_STATE.review);
    enter(run, RUN_STATE.awaitingHuman, 8_000);
    expect(status(run).kind).toBe("ready");
    expect(status(run, { fixRoundLimitReached: false }).kind).toBe("ready");
    expect(status(run, { fixRoundLimitReached: true })).toEqual({ kind: "review-blocks", since: 8_000 });
  });

  it("reports the blocked step and when the run blocked, from the newest blocked event", () => {
    const run = newRun(RUN_STATE.implement);
    event(ENGINE_EVENT.blocked, { runId: run.id, step: "verify", reason: "old" }, 2_000);
    event(ENGINE_EVENT.blocked, { runId: run.id, step: "implement", reason: "new" }, 3_000);
    event(ENGINE_EVENT.blocked, { runId: run.id + 99, step: "other", reason: "other run" }, 4_000);
    enter(run, RUN_STATE.blocked, 3_000);
    expect(status(run)).toEqual({ kind: "blocked", step: "implement", at: 3_000 });
  });

  it("reports who aborted a run and the state it was aborted from", () => {
    const run = newRun(RUN_STATE.implement);
    store.addDecision({ runId: run.id, kind: "abort", comment: abortDecisionComment("josh") });
    enter(run, RUN_STATE.aborted, 9_000);
    expect(status(run)).toEqual({ kind: "aborted", actor: "josh", fromState: "implement" });
  });

  it("reports when the merge happened, falling back to the run's update time", () => {
    const run = newRun(RUN_STATE.merging);
    enter(run, RUN_STATE.done, 12_000);
    expect(status(run)).toEqual({ kind: "merged", mergedAt: 12_000 });
    event(ENGINE_EVENT.merged, { runId: run.id, mergeSha: "abc" }, 11_000);
    expect(status(run)).toEqual({ kind: "merged", mergedAt: 11_000 });
  });

  it("carries only the fields of its kind", () => {
    const run = newRun(RUN_STATE.queued);
    expect(Object.keys(status(run))).toEqual(["kind"]);
    expect(RUN_STATUS_KIND.queued).toBe("queued");
  });
});

describe("abort decision comment", () => {
  it("round-trips the actor through the shared prefix", () => {
    expect(abortDecisionComment("josh")).toBe(`${ABORT_DECISION_PREFIX}josh`);
    expect(abortActorOf(abortDecisionComment("josh"))).toBe("josh");
    expect(abortActorOf("something else")).toBeUndefined();
    expect(abortActorOf(null)).toBeUndefined();
  });
});
