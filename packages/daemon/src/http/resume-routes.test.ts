import path from "node:path";
import { RESUME_ERROR_CODE, ResumeError, Store, type Resume, type ResumeLimits } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempHome, removeDir } from "../test-helpers.js";
import { WEB_ACTOR } from "./api-routes.js";
import { generateToken } from "./auth.js";
import { type FactoryHttpServer, startHttpServer } from "./server.js";

let home: string;
let store: Store;
let server: FactoryHttpServer;
let token: string;
let runId: number;
let calls: Array<[number, string, ResumeLimits]>;
let refuse: ResumeError | undefined;

async function post(reqPath: string, body?: unknown): Promise<{ status: number; json: any }> {
  const origin = `http://127.0.0.1:${server.port}`;
  const res = await fetch(`${origin}${reqPath}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, origin, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, json: await res.json() };
}

/** Mimics the engine: records the call, stores the resume and moves the run, or throws the configured refusal. */
async function fakeResume(id: number, actor: string, limits: ResumeLimits): Promise<Resume> {
  calls.push([id, actor, limits]);
  if (refuse) throw refuse;
  const steps = store.listSteps(id);
  const resume = store.addResume({
    runId: id,
    role: "implement",
    round: 1,
    actor,
    turns: limits.turns ?? null,
    minutes: limits.minutes ?? null,
    budgetUsd: limits.budgetUsd ?? null,
    lastStepId: steps.at(-1)?.id ?? 0,
  });
  store.updateRun(id, { state: "implement" });
  const step = store.createStep({ runId: id, role: "implement", state: "running" });
  store.updateStep(step.id, { resumeId: resume.id });
  return resume;
}

beforeEach(async () => {
  home = await makeTempHome();
  store = Store.open(path.join(home, "state.db"));
  token = generateToken();
  calls = [];
  refuse = undefined;
  const project = store.upsertProject({ mainPath: "/p/a", slug: "a", enabled: true });
  const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "blocked", factoryVersion: "t" });
  store.createStep({ runId: run.id, role: "implement", state: "failed" });
  runId = run.id;
  server = await startHttpServer({ store, token, home, port: 0, resume: fakeResume });
});

afterEach(async () => {
  await server.close();
  store.close();
  await removeDir(home);
});

describe("POST /api/runs/:id/resume", () => {
  it("resumes with the web actor and no limits when there is no body, and returns the step with its resume", async () => {
    const res = await post(`/api/runs/${runId}/resume`);
    expect(res.status).toBe(200);
    expect(calls).toEqual([[runId, WEB_ACTOR, {}]]);
    expect(res.json.run).toMatchObject({ id: runId, state: "implement" });
    expect(res.json.steps[0].resume).toBeNull();
    expect(res.json.steps[1].resume).toMatchObject({ role: "implement", actor: WEB_ACTOR, turns: null });
    expect(res.json.resumes).toHaveLength(1);
  });

  it("passes the limits and the cli actor, and shows them on the resumed step", async () => {
    const res = await post(`/api/runs/${runId}/resume`, { actor: "cli", turns: 300, minutes: 90, budgetUsd: 4 });
    expect(res.status).toBe(200);
    expect(calls).toEqual([[runId, "cli", { turns: 300, minutes: 90, budgetUsd: 4 }]]);
    expect(res.json.steps[1].resume).toMatchObject({ actor: "cli", turns: 300, minutes: 90, budgetUsd: 4 });
  });

  it.each([
    [{ turns: "100" }, "turns must be a number"],
    [{ budgetUsd: true }, "budgetUsd must be a number"],
    [{ actor: "somebody" }, "actor must be"],
    [{ colour: "red" }, "unknown fields: colour"],
    [[1, 2], "body must be a JSON object"],
  ])("answers 400 for the body %j without calling the engine", async (body, message) => {
    const res = await post(`/api/runs/${runId}/resume`, body);
    expect(res.status).toBe(400);
    expect(res.json.error.message).toContain(message);
    expect(calls).toEqual([]);
  });

  it.each([
    [RESUME_ERROR_CODE.notBlocked, 409],
    [RESUME_ERROR_CODE.notResumable, 409],
    [RESUME_ERROR_CODE.notFound, 404],
    [RESUME_ERROR_CODE.invalidLimit, 400],
    [RESUME_ERROR_CODE.stopping, 503],
  ])("maps the engine refusal %s to HTTP %i", async (code, status) => {
    refuse = new ResumeError(code, "refused");
    const res = await post(`/api/runs/${runId}/resume`);
    expect(res.status).toBe(status);
    expect(res.json).toEqual({ error: { code, message: "refused" } });
    expect(store.getRun(runId)!.state).toBe("blocked");
  });

  it("answers 400 for a bad run id, 401 without a token and 403 without an Origin", async () => {
    expect((await post("/api/runs/abc/resume")).json.error.code).toBe("invalid-run-id");
    const origin = `http://127.0.0.1:${server.port}`;
    const url = `${origin}/api/runs/${runId}/resume`;
    expect((await fetch(url, { method: "POST", headers: { origin } })).status).toBe(401);
    expect((await fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}` } })).status).toBe(403);
    expect(calls).toEqual([]);
  });

  it("answers 503 when no engine is attached", async () => {
    const bare = await startHttpServer({ store, token, home, port: 0 });
    try {
      const origin = `http://127.0.0.1:${bare.port}`;
      const res = await fetch(`${origin}/api/runs/${runId}/resume`, { method: "POST", headers: { authorization: `Bearer ${token}`, origin } });
      expect(res.status).toBe(503);
    } finally {
      await bare.close();
    }
  });
});
