import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Store, type Project } from "../store/index.js";
import { ENGINE_EVENT, RUN_STATE } from "./constants.js";
import { humanWaitMs } from "./human-wait.js";

let home: string;
let store: Store;
let project: Project;
let clock = 0;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "factory-wait-"));
  clock = 0;
  store = Store.open(join(home, "state.db"), () => clock);
  project = store.upsertProject({ mainPath: home, slug: "proj" });
});

afterEach(async () => {
  store.close();
  await rm(home, { recursive: true, force: true });
});

describe("humanWaitMs", () => {
  const change = (runId: number, to: string, at: number) => {
    clock = at;
    return store.appendEvent({ projectId: project.id, taskId: "TASK-1", kind: ENGINE_EVENT.stateChanged, payload: { runId, from: "x", to } });
  };

  it("is the time from entering a waiting state to the decision, and null for a decision made while not waiting", () => {
    const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: RUN_STATE.queued, factoryVersion: "v" });
    change(run.id, RUN_STATE.awaitingPlan, 1_000);
    const planDecision = store.addDecision({ runId: run.id, kind: "approve-plan", at: 4_000 });
    change(run.id, RUN_STATE.claimed, 4_000);
    change(run.id, RUN_STATE.implement, 4_100);
    change(run.id, RUN_STATE.awaitingHuman, 9_000);
    const sendBack = store.addDecision({ runId: run.id, kind: "send_back", comment: "x", at: 10_500 });
    change(run.id, RUN_STATE.fix, 10_500);
    const liveAbort = store.addDecision({ runId: run.id, kind: "abort", at: 11_000 });

    const waits = humanWaitMs(store, run);
    expect(waits.get(planDecision.id)).toBe(3_000);
    expect(waits.get(sendBack.id)).toBe(1_500);
    expect(waits.get(liveAbort.id)).toBeNull();
  });

  it("ignores events of other runs of the same task", () => {
    const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: RUN_STATE.queued, factoryVersion: "v" });
    const other = store.createRun({ projectId: project.id, taskId: "TASK-1", state: RUN_STATE.queued, factoryVersion: "v" });
    change(other.id, RUN_STATE.awaitingHuman, 500);
    const decision = store.addDecision({ runId: run.id, kind: "abort", at: 900 });
    expect(humanWaitMs(store, run).get(decision.id)).toBeNull();
  });
});
