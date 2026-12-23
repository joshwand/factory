import path from "node:path";
import { Store } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ASSIGN_ERROR_CODE, AssignError, type AssignToFactoryFn } from "../assign.js";
import { makeTempHome, removeDir } from "../test-helpers.js";
import { generateToken } from "./auth.js";
import { type FactoryHttpServer, startHttpServer } from "./server.js";

let home: string;
let store: Store;
let server: FactoryHttpServer | undefined;
let token: string;
let projectId: number;
let seen: Array<{ taskId: string; hasOpenRun: boolean }>;
let impl: AssignToFactoryFn;

const post = async (reqPath: string, auth = true): Promise<{ status: number; json: any }> => {
  const origin = `http://127.0.0.1:${server!.port}`;
  const res = await fetch(`${origin}${reqPath}`, { method: "POST", headers: { ...(auth ? { authorization: `Bearer ${token}` } : {}), origin } });
  return { status: res.status, json: await res.json() };
};

const start = async (withDep: boolean): Promise<void> => {
  server = await startHttpServer({
    store,
    token,
    home,
    port: 0,
    ...(withDep ? { assignToFactory: (p, t, open) => (seen.push({ taskId: t.taskId, hasOpenRun: open }), impl(p, t, open)) } : {}),
  });
};

beforeEach(async () => {
  home = await makeTempHome();
  store = Store.open(path.join(home, "state.db"));
  token = generateToken();
  seen = [];
  impl = async (_p, t) => ({ assignees: [...t.assignees, "@factory"], status: "Up Next", held: false });
  projectId = store.upsertProject({ mainPath: "/p/a", slug: "a", enabled: true }).id;
  store.upsertTaskSnapshot({ projectId, taskId: "TASK-1", status: "To Do", assignees: ["@ann"], title: "t", raw: {} });
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  store.close();
  await removeDir(home);
});

const URL_OF = (id: string): string => `/api/projects/a/tasks/${id}/assign-factory`;

describe("POST /api/projects/:slug/tasks/:taskId/assign-factory", () => {
  it("passes the snapshot to the dependency and returns its result", async () => {
    await start(true);
    const res = await post(URL_OF("TASK-1"));
    expect(res.status).toBe(200);
    expect(res.json).toEqual({ taskId: "TASK-1", assignees: ["@ann", "@factory"], status: "Up Next", held: false });
    expect(seen).toEqual([{ taskId: "TASK-1", hasOpenRun: false }]);
  });
  it("tells the dependency about an open run", async () => {
    store.createRun({ projectId, taskId: "TASK-1", state: "claimed", factoryVersion: "t" });
    await start(true);
    await post(URL_OF("TASK-1"));
    expect(seen).toEqual([{ taskId: "TASK-1", hasOpenRun: true }]);
  });
  it("reports a held write", async () => {
    impl = async () => ({ assignees: ["@factory"], status: "Up Next", held: true, branch: "main" });
    await start(true);
    const res = await post(URL_OF("TASK-1"));
    expect(res.json).toMatchObject({ held: true, branch: "main" });
  });
  it.each([
    [ASSIGN_ERROR_CODE.done, 409],
    [ASSIGN_ERROR_CODE.alreadyAssigned, 409],
    [ASSIGN_ERROR_CODE.openRun, 409],
  ])("answers a %s refusal with %i and its code", async (code, status) => {
    impl = async () => {
      throw new AssignError(code, "refused");
    };
    await start(true);
    const res = await post(URL_OF("TASK-1"));
    expect(res.status).toBe(status);
    expect(res.json.error.code ?? res.json.code).toBe(code);
  });
  it("answers 404 for an unknown task or project and 400 for a malformed id", async () => {
    await start(true);
    expect((await post(URL_OF("TASK-99"))).status).toBe(404);
    expect((await post("/api/projects/nope/tasks/TASK-1/assign-factory")).status).toBe(404);
    expect((await post(URL_OF("bad%20id"))).status).toBe(400);
    expect(seen).toEqual([]);
  });
  it("answers 401 without the token", async () => {
    await start(true);
    expect((await post(URL_OF("TASK-1"), false)).status).toBe(401);
    expect(seen).toEqual([]);
  });
  it("answers 503 when the engine is not wired", async () => {
    await start(false);
    expect((await post(URL_OF("TASK-1"))).status).toBe(503);
  });
});
