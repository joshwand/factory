import path from "node:path";
import { RESOLVE_CONFLICTS_ERROR_CODE, ResolveConflictsError, Store } from "@factory/core";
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
let calls: Array<[number, string, string]>;
let refuse: Error | undefined;

async function post(reqPath: string, body?: string, headers: Record<string, string> = {}): Promise<{ status: number; json: any }> {
  const origin = `http://127.0.0.1:${server!.port}`;
  const res = await fetch(`${origin}${reqPath}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, origin, ...(body === undefined ? {} : { "content-type": "application/json" }), ...headers },
    ...(body === undefined ? {} : { body }),
  });
  return { status: res.status, json: await res.json().catch(() => undefined) };
}

beforeEach(async () => {
  home = await makeTempHome();
  store = Store.open(path.join(home, "state.db"));
  token = generateToken();
  calls = [];
  refuse = undefined;
  const project = store.upsertProject({ mainPath: "/p/a", slug: "a", enabled: true });
  runId = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "awaiting-human", factoryVersion: "t" }).id;
  server = await startHttpServer({
    store,
    token,
    home,
    port: 0,
    resolveConflicts: async (id, comment, actor) => {
      calls.push([id, comment, actor]);
      if (refuse) throw refuse;
      store.updateRun(id, { state: "fix", round: 2 });
      return { round: 2, outcome: "fix" };
    },
  });
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  store.close();
  await removeDir(home);
});

describe("POST /api/runs/:id/resolve-conflicts", () => {
  it("accepts an empty body, passes no comment and the web actor, and returns the run detail with the outcome", async () => {
    const res = await post(`/api/runs/${runId}/resolve-conflicts`);
    expect(res.status).toBe(200);
    expect(calls).toEqual([[runId, "", WEB_ACTOR]]);
    expect(res.json.run.state).toBe("fix");
    expect(res.json.conflictResolution).toEqual({ round: 2, outcome: "fix" });
  });

  it("accepts {} and {text}, and records the cli actor when the body names it", async () => {
    await post(`/api/runs/${runId}/resolve-conflicts`, JSON.stringify({}));
    await post(`/api/runs/${runId}/resolve-conflicts`, JSON.stringify({ text: "keep both", actor: CLI_ACTOR }));
    expect(calls).toEqual([
      [runId, "", WEB_ACTOR],
      [runId, "keep both", CLI_ACTOR],
    ]);
  });

  it.each([[JSON.stringify({ text: 5 })], ["not json"], [JSON.stringify({ actor: "root" })], [JSON.stringify(["x"])]])("rejects the body %s with 400 and starts nothing", async (body) => {
    expect((await post(`/api/runs/${runId}/resolve-conflicts`, body)).status).toBe(400);
    expect(calls).toEqual([]);
  });

  it.each([
    [RESOLVE_CONFLICTS_ERROR_CODE.notFound, 404],
    [RESOLVE_CONFLICTS_ERROR_CODE.notConflicted, 409],
    [RESOLVE_CONFLICTS_ERROR_CODE.openQuestion, 409],
    [RESOLVE_CONFLICTS_ERROR_CODE.busy, 409],
    [RESOLVE_CONFLICTS_ERROR_CODE.mergeFailed, 409],
    [RESOLVE_CONFLICTS_ERROR_CODE.stopping, 503],
  ])("maps the %s refusal to %i", async (code, status) => {
    refuse = new ResolveConflictsError(code, `refused: ${code}`);
    const res = await post(`/api/runs/${runId}/resolve-conflicts`);
    expect(res.status).toBe(status);
    expect(res.json).toEqual({ error: { code, message: `refused: ${code}` } });
  });

  it("answers 503 when the server has no engine", async () => {
    await server!.close();
    server = await startHttpServer({ store, token, home, port: 0 });
    expect((await post(`/api/runs/${runId}/resolve-conflicts`)).status).toBe(503);
  });

  it("answers 403 without an Origin header and 401 without the token", async () => {
    const base = `http://127.0.0.1:${server!.port}/api/runs/${runId}/resolve-conflicts`;
    expect((await fetch(base, { method: "POST", headers: { authorization: `Bearer ${token}` } })).status).toBe(403);
    expect((await fetch(base, { method: "POST", headers: { origin: `http://127.0.0.1:${server!.port}` } })).status).toBe(401);
    expect(calls).toEqual([]);
  });
});
