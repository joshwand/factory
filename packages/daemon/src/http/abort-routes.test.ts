import path from "node:path";
import { ABORT_ERROR_CODE, AbortError, Store, type Run } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempHome, removeDir } from "../test-helpers.js";
import { WEB_ACTOR } from "./api-routes.js";
import { generateToken } from "./auth.js";
import { type FactoryHttpServer, startHttpServer } from "./server.js";

const ACTIONS = ["abort", "retry"] as const;

let home: string;
let store: Store;
let server: FactoryHttpServer;
let token: string;
let runId: number;
let calls: Array<[string, number, string]>;
let freshRun: Run;
let refuse: AbortError | undefined;

async function post(reqPath: string): Promise<{ status: number; json: any }> {
  const origin = `http://127.0.0.1:${server.port}`;
  const res = await fetch(`${origin}${reqPath}`, { method: "POST", headers: { authorization: `Bearer ${token}`, origin } });
  return { status: res.status, json: await res.json() };
}

/** Mimics the engine: aborts the run in the store, or throws the configured refusal. */
function fakeEngine(kind: string) {
  return async (id: number, actor: string): Promise<Run> => {
    calls.push([kind, id, actor]);
    if (refuse) throw refuse;
    store.updateRun(id, { state: "aborted" });
    return freshRun;
  };
}

beforeEach(async () => {
  home = await makeTempHome();
  store = Store.open(path.join(home, "state.db"));
  token = generateToken();
  calls = [];
  refuse = undefined;
  const project = store.upsertProject({ mainPath: "/p/a", slug: "a", enabled: true });
  const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "blocked", factoryVersion: "t" });
  store.updateRun(run.id, { outcome: "factory turn limit reached" });
  runId = run.id;
  freshRun = { ...run, id: run.id + 100, runNumber: 2, state: "queued" };
  server = await startHttpServer({ store, token, home, port: 0, abort: async (id, actor) => void (await fakeEngine("abort")(id, actor)), retry: fakeEngine("retry") });
});

afterEach(async () => {
  await server.close();
  store.close();
  await removeDir(home);
});

describe.each(ACTIONS)("POST /api/runs/:id/%s", (action) => {
  it("calls the engine with the web actor and returns the run detail", async () => {
    const res = await post(`/api/runs/${runId}/${action}`);
    expect(res.status).toBe(200);
    expect(calls).toEqual([[action, runId, WEB_ACTOR]]);
    expect(res.json.run).toMatchObject({ id: runId, state: "aborted", outcome: "factory turn limit reached" });
    if (action === "retry") expect(res.json.newRunId).toBe(freshRun.id);
  });

  it("answers 409 when the run is not blocked", async () => {
    refuse = new AbortError(ABORT_ERROR_CODE.notBlocked, "run is queued, not blocked");
    const res = await post(`/api/runs/${runId}/${action}`);
    expect(res.status).toBe(409);
    expect(res.json).toEqual({ error: { code: "not-blocked", message: "run is queued, not blocked" } });
    expect(store.getRun(runId)!.state).toBe("blocked");
  });

  it("answers 404 for an unknown run", async () => {
    refuse = new AbortError(ABORT_ERROR_CODE.notFound, "run 9999 does not exist");
    const res = await post(`/api/runs/9999/${action}`);
    expect(res.status).toBe(404);
    expect(res.json.error.code).toBe("not-found");
  });

  it("answers 503 while the engine is stopping", async () => {
    refuse = new AbortError(ABORT_ERROR_CODE.stopping, "the engine is shutting down");
    expect((await post(`/api/runs/${runId}/${action}`)).status).toBe(503);
  });

  it("answers 400 for a bad run id without calling the engine", async () => {
    const res = await post(`/api/runs/abc/${action}`);
    expect(res.status).toBe(400);
    expect(res.json.error.code).toBe("invalid-run-id");
    expect(calls).toEqual([]);
  });

  it("answers 401 without a token and 403 without an Origin", async () => {
    const origin = `http://127.0.0.1:${server.port}`;
    const url = `${origin}/api/runs/${runId}/${action}`;
    expect((await fetch(url, { method: "POST", headers: { origin } })).status).toBe(401);
    expect((await fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}` } })).status).toBe(403);
    expect(calls).toEqual([]);
  });

  it("answers 405 to GET", async () => {
    const res = await fetch(`http://127.0.0.1:${server.port}/api/runs/${runId}/${action}`, { headers: { authorization: `Bearer ${token}` } });
    expect(res.status).toBe(405);
  });
});

describe("without an engine", () => {
  it.each(ACTIONS)("answers 503 on %s", async (action) => {
    await server.close();
    server = await startHttpServer({ store, token, home, port: 0 });
    expect((await post(`/api/runs/${runId}/${action}`)).status).toBe(503);
  });
});
