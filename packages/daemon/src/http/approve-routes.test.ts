import path from "node:path";
import { APPROVE_ERROR_CODE, APPROVE_PLAN_ERROR_CODE, ApproveError, ApprovePlanError, Store } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempHome, removeDir } from "../test-helpers.js";
import { CLI_ACTOR, WEB_ACTOR } from "./api-routes.js";
import { generateToken } from "./auth.js";
import { type FactoryHttpServer, startHttpServer } from "./server.js";

let home: string;
let store: Store;
let server: FactoryHttpServer | undefined;
let token: string;
let runId: number;
let calls: Array<[number, string]>;
let planCalls: Array<[number, string]>;
let refuse: Error | undefined;

async function post(reqPath: string, body?: string): Promise<{ status: number; json: any }> {
  const origin = `http://127.0.0.1:${server!.port}`;
  const res = await fetch(`${origin}${reqPath}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, origin, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body }),
  });
  return { status: res.status, json: await res.json() };
}

async function get(reqPath: string): Promise<{ status: number; json: any }> {
  const origin = `http://127.0.0.1:${server!.port}`;
  const res = await fetch(`${origin}${reqPath}`, { headers: { authorization: `Bearer ${token}`, origin } });
  return { status: res.status, json: await res.json() };
}

beforeEach(async () => {
  home = await makeTempHome();
  store = Store.open(path.join(home, "state.db"));
  token = generateToken();
  calls = [];
  planCalls = [];
  refuse = undefined;
  const project = store.upsertProject({ mainPath: "/p/a", slug: "a", enabled: true });
  runId = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "awaiting-human", factoryVersion: "t" }).id;
  server = await startHttpServer({
    store,
    token,
    home,
    port: 0,
    approve: async (id, actor) => {
      calls.push([id, actor]);
      if (refuse) throw refuse;
      store.updateRun(id, { state: "merging" });
    },
    approvePlan: async (id, actor) => {
      planCalls.push([id, actor]);
      if (refuse) throw refuse;
      store.updateRun(id, { state: "claimed" });
    },
  });
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  store.close();
  await removeDir(home);
});

describe("POST /api/runs/:id/approve", () => {
  it("calls the engine with the web actor and returns the run detail", async () => {
    const res = await post(`/api/runs/${runId}/approve`);
    expect(res.status).toBe(200);
    expect(calls).toEqual([[runId, WEB_ACTOR]]);
    expect(res.json.run).toMatchObject({ id: runId, state: "merging" });
    expect(res.json.merge).toBeNull();
  });

  it("records the cli actor when the body names it", async () => {
    const res = await post(`/api/runs/${runId}/approve`, JSON.stringify({ actor: CLI_ACTOR }));
    expect(res.status).toBe(200);
    expect(calls).toEqual([[runId, CLI_ACTOR]]);
  });

  it.each([[JSON.stringify({ actor: "root" })], [JSON.stringify({})], ["not json"], [JSON.stringify({ actor: 5 })]])(
    "rejects the body %s and approves nothing",
    async (body) => {
      const res = await post(`/api/runs/${runId}/approve`, body);
      expect(res.status).toBe(400);
      expect(calls).toEqual([]);
    },
  );

  it.each([
    [APPROVE_ERROR_CODE.notAwaitingHuman, 409],
    [APPROVE_ERROR_CODE.openQuestion, 409],
    [APPROVE_ERROR_CODE.notFound, 404],
    [APPROVE_ERROR_CODE.stopping, 503],
  ])("maps the %s refusal to %i", async (code, status) => {
    refuse = new ApproveError(code, `refused: ${code}`);
    const res = await post(`/api/runs/${runId}/approve`);
    expect(res.status).toBe(status);
    expect(res.json).toEqual({ error: { code, message: `refused: ${code}` } });
    expect(store.getRun(runId)!.state).toBe("awaiting-human");
  });

  it("answers 500 for an error that is not an ApproveError, even one carrying an approve code", async () => {
    refuse = Object.assign(new Error("boom"), { code: APPROVE_ERROR_CODE.openQuestion });
    expect((await post(`/api/runs/${runId}/approve`)).status).toBe(500);
  });

  it("answers 500 for an error without an approve code", async () => {
    refuse = new Error("boom");
    expect((await post(`/api/runs/${runId}/approve`)).status).toBe(500);
  });

  it("answers 503 when no engine is wired", async () => {
    await server!.close();
    server = await startHttpServer({ store, token, home, port: 0 });
    const res = await post(`/api/runs/${runId}/approve`);
    expect(res.status).toBe(503);
    expect(res.json.error.code).toBe("unavailable");
  });

  it("rejects a request without the token", async () => {
    const origin = `http://127.0.0.1:${server!.port}`;
    const res = await fetch(`${origin}/api/runs/${runId}/approve`, { method: "POST", headers: { origin } });
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
  });
});

describe("POST /api/runs/:id/approve-plan", () => {
  beforeEach(() => {
    store.updateRun(runId, { state: "awaiting-plan" });
  });

  it("calls the engine with the web actor and returns the run detail", async () => {
    const res = await post(`/api/runs/${runId}/approve-plan`);
    expect(res.status).toBe(200);
    expect(planCalls).toEqual([[runId, WEB_ACTOR]]);
    expect(calls).toEqual([]);
    expect(res.json.run).toMatchObject({ id: runId, state: "claimed" });
  });

  it("records the cli actor when the body names it", async () => {
    await post(`/api/runs/${runId}/approve-plan`, JSON.stringify({ actor: CLI_ACTOR }));
    expect(planCalls).toEqual([[runId, CLI_ACTOR]]);
  });

  it("rejects a body that names another actor and approves nothing", async () => {
    expect((await post(`/api/runs/${runId}/approve-plan`, JSON.stringify({ actor: "root" }))).status).toBe(400);
    expect(planCalls).toEqual([]);
  });

  it.each([
    [APPROVE_PLAN_ERROR_CODE.notAwaitingPlan, 409],
    [APPROVE_PLAN_ERROR_CODE.notFound, 404],
    [APPROVE_PLAN_ERROR_CODE.stopping, 503],
  ])("maps the %s refusal to %i", async (code, status) => {
    refuse = new ApprovePlanError(code, `refused: ${code}`);
    const res = await post(`/api/runs/${runId}/approve-plan`);
    expect(res.status).toBe(status);
    expect(res.json).toEqual({ error: { code, message: `refused: ${code}` } });
    expect(store.getRun(runId)!.state).toBe("awaiting-plan");
  });

  it("answers 500 for an error that is not an ApprovePlanError", async () => {
    refuse = new Error("boom");
    expect((await post(`/api/runs/${runId}/approve-plan`)).status).toBe(500);
  });

  it("answers 503 when no engine is wired", async () => {
    await server!.close();
    server = await startHttpServer({ store, token, home, port: 0 });
    expect((await post(`/api/runs/${runId}/approve-plan`)).status).toBe(503);
  });
});

describe("run summary openQuestion", () => {
  it("is false for an awaiting-human run without an asked step and true once the verify step asked", async () => {
    expect((await get(`/api/runs/${runId}`)).json.run.openQuestion).toBe(false);
    const step = store.createStep({ runId, role: "verify", state: "asked" });
    store.addQuestion({ runId, stepId: step.id, question: "Which database?" });
    expect((await get(`/api/runs/${runId}`)).json.run.openQuestion).toBe(true);
    expect((await get(`/api/runs`)).json.runs[0].openQuestion).toBe(true);
  });

  it("lists the open questions with their text, and none when the run waits on review", async () => {
    expect((await get(`/api/runs/${runId}`)).json.run.openQuestions).toEqual([]);
    const step = store.createStep({ runId, role: "verify", state: "asked" });
    const question = store.addQuestion({ runId, stepId: step.id, question: "Which database?" });
    expect((await get(`/api/runs`)).json.runs[0].openQuestions).toEqual([{ id: question.id, question: "Which database?" }]);
  });
});

describe("run summary status", () => {
  it("is ready for an awaiting-human run, and a question once the verify step asked, on the run list and the run detail", async () => {
    expect((await get(`/api/runs/${runId}`)).json.run.status.kind).toBe("ready");
    expect((await get(`/api/runs`)).json.runs[0].status.kind).toBe("ready");
    const step = store.createStep({ runId, role: "verify", state: "asked" });
    store.addQuestion({ runId, stepId: step.id, question: "Which database?" });
    const detail = (await get(`/api/runs/${runId}`)).json.run.status;
    expect(detail).toMatchObject({ kind: "question", role: "verify" });
    expect(Object.keys(detail).sort()).toEqual(["askedAt", "kind", "role"]);
    expect((await get(`/api/runs`)).json.runs[0].status).toEqual(detail);
  });

  it("is on the task list's open run", async () => {
    const run = store.getRun(runId)!;
    const slug = store.getProject(run.projectId)!.slug;
    store.upsertTaskSnapshot({ projectId: run.projectId, taskId: run.taskId, status: "In Progress", assignees: [], title: "t", raw: {} });
    const tasks = (await get(`/api/projects/${slug}/tasks`)).json.tasks as { taskId: string; openRun: { status: { kind: string } } | null }[];
    expect(tasks.find((t) => t.taskId === run.taskId)?.openRun?.status.kind).toBe("ready");
  });
});

describe("run summary for a plan waiting for approval", () => {
  it("has state awaiting-plan and no open question, apart from a question asked during the plan step", async () => {
    const step = store.createStep({ runId, role: "plan", state: "done" });
    store.updateRun(runId, { state: "awaiting-plan" });
    const parked = (await get(`/api/runs/${runId}`)).json.run;
    expect(parked).toMatchObject({ state: "awaiting-plan", openQuestion: false, currentStepRole: "plan" });

    store.updateStep(step.id, { state: "asked" });
    store.addQuestion({ runId, stepId: step.id, question: "Which database?" });
    store.updateRun(runId, { state: "awaiting-human" });
    const asked = (await get(`/api/runs/${runId}`)).json.run;
    expect(asked).toMatchObject({ state: "awaiting-human", openQuestion: true });
  });
});

describe("run detail merge field", () => {
  it("is null before a merge step has finished", async () => {
    expect((await get(`/api/runs/${runId}`)).json.merge).toBeNull();
  });

  it("carries the latest merge step output", async () => {
    const refused = { status: "refused", reason: "conflict", detail: "CONFLICT in a.txt", files: ["a.txt"] };
    const merged = { status: "merged", mergeSha: "abc", closeSha: "def", testsRan: true, testLog: "merge-tests.log" };
    for (const output of [refused, merged]) {
      const step = store.createStep({ runId, role: "merge", state: "done" });
      store.saveStepOutput(step.id, output);
    }
    expect((await get(`/api/runs/${runId}`)).json.merge).toEqual(merged);
  });
});
