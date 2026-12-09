import path from "node:path";
import { SEND_BACK_ERROR_CODE, SendBackError, Store } from "@factory/core";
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

async function post(reqPath: string, body?: string): Promise<{ status: number; json: any }> {
  const origin = `http://127.0.0.1:${server!.port}`;
  const res = await fetch(`${origin}${reqPath}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, origin, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body }),
  });
  return { status: res.status, json: await res.json() };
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
    sendBack: async (id, comment, actor) => {
      calls.push([id, comment, actor]);
      if (refuse) throw refuse;
      store.addDecision({ runId: id, kind: "send_back", comment });
      store.updateRun(id, { state: "fix" });
    },
  });
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  store.close();
  await removeDir(home);
});

describe("POST /api/runs/:id/send-back", () => {
  it("passes the comment and the web actor to the engine and returns the run detail with the decision", async () => {
    const res = await post(`/api/runs/${runId}/send-back`, JSON.stringify({ text: "Rename it" }));
    expect(res.status).toBe(200);
    expect(calls).toEqual([[runId, "Rename it", WEB_ACTOR]]);
    expect(res.json.run.state).toBe("fix");
    expect(res.json.decisions).toMatchObject([{ kind: "send_back", comment: "Rename it", waitedMs: null }]);
  });

  it("records the cli actor when the body names it", async () => {
    await post(`/api/runs/${runId}/send-back`, JSON.stringify({ text: "x", actor: CLI_ACTOR }));
    expect(calls[0]![2]).toBe(CLI_ACTOR);
  });

  it.each([[JSON.stringify({})], [JSON.stringify({ text: 5 })], ["not json"], [JSON.stringify({ text: "x", actor: "root" })], [JSON.stringify(["x"])]])(
    "rejects the body %s and sends nothing back",
    async (body) => {
      expect((await post(`/api/runs/${runId}/send-back`, body)).status).toBe(400);
      expect(calls).toEqual([]);
    },
  );

  it.each([
    [SEND_BACK_ERROR_CODE.notFound, 404],
    [SEND_BACK_ERROR_CODE.emptyComment, 400],
    [SEND_BACK_ERROR_CODE.notSendable, 409],
    [SEND_BACK_ERROR_CODE.openQuestion, 409],
    [SEND_BACK_ERROR_CODE.stopping, 503],
  ])("maps the %s refusal to %i", async (code, status) => {
    refuse = new SendBackError(code, `refused: ${code}`);
    const res = await post(`/api/runs/${runId}/send-back`, JSON.stringify({ text: "x" }));
    expect(res.status).toBe(status);
    expect(res.json).toEqual({ error: { code, message: `refused: ${code}` } });
  });

  it("answers 503 when the server has no engine", async () => {
    await server!.close();
    server = await startHttpServer({ store, token, home, port: 0 });
    expect((await post(`/api/runs/${runId}/send-back`, JSON.stringify({ text: "x" }))).status).toBe(503);
  });
});
