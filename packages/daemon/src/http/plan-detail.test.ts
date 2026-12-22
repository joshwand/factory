import path from "node:path";
import { type PlanStepOutput, Store, taskPlanDigest } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempHome, removeDir } from "../test-helpers.js";
import type { TaskDetailReader } from "./api-routes.js";
import { generateToken } from "./auth.js";
import { type FactoryHttpServer, startHttpServer } from "./server.js";

const task = { title: "Do it", description: "why", acceptanceCriteria: [{ text: "a" }], definitionOfDone: [], references: [], implementationPlan: "" };
const plan: PlanStepOutput = {
  implementationPlan: "1. change it",
  verificationPlan: "### AC1\nwill test",
  scenarios: [],
  expectedMethods: [],
  context: [
    { path: "src/a.ts", why: "the code" },
    { path: "docs/gone.md", why: "the design" },
  ],
  existingPlan: { verdict: "insufficient", reason: "it names no files" },
  missingContext: ["docs/gone.md"],
  rejectedContext: [{ path: "/etc/passwd", reason: "absolute path outside the worktree and the run evidence folders" }],
  taskDigest: taskPlanDigest(task),
};

let home: string;
let store: Store;
let server: FactoryHttpServer | undefined;
let token: string;
let runId: number;
let currentTask: Partial<typeof task>;
let readFails: boolean;

async function getRun(): Promise<any> {
  const origin = `http://127.0.0.1:${server!.port}`;
  const res = await fetch(`${origin}/api/runs/${runId}`, { headers: { authorization: `Bearer ${token}`, origin } });
  return res.json();
}

function savePlan(output: unknown): void {
  const step = store.createStep({ runId, role: "plan", state: "done" });
  store.saveStepOutput(step.id, output);
}

beforeEach(async () => {
  home = await makeTempHome();
  store = Store.open(path.join(home, "state.db"));
  token = generateToken();
  currentTask = {};
  readFails = false;
  const project = store.upsertProject({ mainPath: "/p/a", slug: "a", enabled: true });
  runId = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "awaiting-plan", factoryVersion: "t" }).id;
  const readTaskDetail: TaskDetailReader = async () => {
    if (readFails) throw new Error("backlog unavailable");
    const full = { ...task, ...currentTask };
    return { description: full.description, acceptanceCriteria: full.acceptanceCriteria, definitionOfDone: [], references: [], planDigest: taskPlanDigest(full) };
  };
  server = await startHttpServer({ store, token, home, port: 0, readTaskDetail });
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  store.close();
  await removeDir(home);
});

describe("run detail plan field", () => {
  it("is null for a run without a finished plan step", async () => {
    expect((await getRun()).plan).toBeNull();
  });

  it("carries the plan, its verdict and the missing context paths, without the stored digest", async () => {
    savePlan(plan);
    const { plan: shown } = await getRun();
    expect(shown).toMatchObject({
      implementationPlan: "1. change it",
      verificationPlan: "### AC1\nwill test",
      existingPlan: { verdict: "insufficient", reason: "it names no files" },
      missingContext: ["docs/gone.md"],
      rejectedContext: [{ path: "/etc/passwd", reason: "absolute path outside the worktree and the run evidence folders" }],
    });
    expect(shown.context).toHaveLength(2);
    expect(shown).not.toHaveProperty("taskDigest");
  });

  it("carries the proposed criteria changes, for the latest plan and for each version", async () => {
    const criteriaChanges = { remove: [{ number: 1, text: "a" }], amend: [], add: ["b"] };
    const criteriaRejected = [{ number: 9, text: "z", reason: "no criterion has this number" }];
    savePlan({ ...plan, criteriaChanges, criteriaRejected });
    savePlan({ ...plan, implementationPlan: "second" });
    const { plan: shown } = await getRun();
    expect(shown.criteriaChanges).toBeUndefined();
    expect(shown.versions[0].criteriaRejected).toEqual(criteriaRejected);
    expect(shown.versions.map((v: { criteriaChanges?: unknown }) => v.criteriaChanges)).toEqual([criteriaChanges, undefined]);
    store.updateRun(runId, { state: "awaiting-plan" });
    savePlan({ ...plan, criteriaChanges });
    expect((await getRun()).plan.criteriaChanges).toEqual(criteriaChanges);
  });

  it("carries the scenarios and expected methods, for the latest plan and for each version, and empty lists for a plan stored without them", async () => {
    const scenarios = [{ name: "Empty list", spec: "shows the empty message", steps: ["open", "look"] }];
    const expectedMethods = [{ kind: "ac", number: 1, method: "observed" }];
    const { scenarios: _s, expectedMethods: _m, ...stored } = plan;
    savePlan(stored);
    const first = (await getRun()).plan;
    expect(first.scenarios).toEqual([]);
    expect(first.expectedMethods).toEqual([]);
    savePlan({ ...plan, scenarios, expectedMethods });
    const { plan: shown } = await getRun();
    expect(shown.scenarios).toEqual(scenarios);
    expect(shown.expectedMethods).toEqual(expectedMethods);
    expect(shown.versions.map((v: { scenarios: unknown }) => v.scenarios)).toEqual([[], scenarios]);
    expect(shown.versions[1].expectedMethods).toEqual(expectedMethods);
  });

  it("says the task is unchanged while it matches what the plan was made from", async () => {
    savePlan(plan);
    expect((await getRun()).plan.taskChanged).toBe(false);
  });

  it("says the task changed when a field the plan depends on changed", async () => {
    savePlan(plan);
    currentTask = { acceptanceCriteria: [{ text: "a" }, { text: "b" }] };
    expect((await getRun()).plan.taskChanged).toBe(true);
  });

  it("does not claim a change when the task cannot be read or the plan has no digest", async () => {
    savePlan(plan);
    readFails = true;
    expect((await getRun()).plan.taskChanged).toBeNull();
    readFails = false;
    const { taskDigest: _digest, ...old } = plan;
    savePlan(old);
    expect((await getRun()).plan.taskChanged).toBeNull();
  });

  it("does not read the task once the run is past plan approval", async () => {
    savePlan(plan);
    store.updateRun(runId, { state: "implement" });
    readFails = true;
    expect((await getRun()).plan.taskChanged).toBeNull();
  });
});

it("lists stored attempts by run but derives the open state from eligible steps only", async () => {
  const other = store.createRun({ projectId: store.getRun(runId)!.projectId, taskId: "TASK-2", state: "done", factoryVersion: "t" });
  store.addStatements(other.id, null, 1, [{ kind: "problem", title: "Other run", author: "factory" }]);
  store.addStatements(runId, null, 1, [{ kind: "problem", title: "This run", author: "factory" }]);
  const failed = store.createStep({runId, role:"review", state:"failed"});
  store.addStatements(runId, failed.id, 1, [{kind:"verdict", title:"Failed attempt", author:"review:m", status:"confirmed", replyTo:["s1"]}]);
  const origin = `http://127.0.0.1:${server!.port}`;
  const response = await fetch(`${origin}/api/runs/${runId}/statements`, {headers:{authorization:`Bearer ${token}`,origin}});
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject([
    { record: { ref: "s1", title: "This run" }, state: "open" },
    { record: { ref: "s2", title: "Failed attempt" }, state: "Excluded from current Evidence" },
  ]);
});
