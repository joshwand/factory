import path from "node:path";
import { REPLY_ERROR_CODE, ReplyError, Store } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempHome, removeDir } from "../test-helpers.js";
import { MAX_REPLY_BODY_BYTES } from "./api-routes.js";
import { generateToken } from "./auth.js";
import { type FactoryHttpServer, startHttpServer } from "./server.js";

let home: string;
let store: Store;
let server: FactoryHttpServer;
let token: string;
let runId: number;
let calls: Array<[number, string]>;
let replyImpl: (runId: number, text: string) => Promise<void>;

async function post(reqPath: string, body: string): Promise<{ status: number; json: any }> {
  const origin = `http://127.0.0.1:${server.port}`;
  const res = await fetch(`${origin}${reqPath}`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, origin, "content-type": "application/json" },
    body,
  });
  return { status: res.status, json: await res.json() };
}

beforeEach(async () => {
  home = await makeTempHome();
  store = Store.open(path.join(home, "state.db"));
  token = generateToken();
  calls = [];
  replyImpl = async (id, text) => {
    calls.push([id, text]);
  };
  const project = store.upsertProject({ mainPath: "/p/a", slug: "a", enabled: true });
  const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "awaiting-human", factoryVersion: "t" });
  runId = run.id;
  const step = store.createStep({ runId, role: "implement", state: "asked" });
  store.addQuestion({ runId, stepId: step.id, question: "which db?" });
  server = await startHttpServer({ store, token, home, port: 0, reply: (id, text) => replyImpl(id, text) });
});

afterEach(async () => {
  await server.close();
  store.close();
  await removeDir(home);
});

describe("POST /api/runs/:id/reply", () => {
  it("returns the run detail with its questions and passes the text to the engine", async () => {
    const res = await post(`/api/runs/${runId}/reply`, JSON.stringify({ text: "use sqlite" }));
    expect(res.status).toBe(200);
    expect(calls).toEqual([[runId, "use sqlite"]]);
    expect(res.json.run.id).toBe(runId);
    expect(res.json.questions).toEqual([
      expect.objectContaining({ stepId: expect.any(Number), question: "which db?", reply: null, repliedAt: null }),
    ]);
  });

  it("includes questions in GET /api/runs/:id", async () => {
    const res = await fetch(`http://127.0.0.1:${server.port}/api/runs/${runId}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    const json = (await res.json()) as any;
    expect(res.status).toBe(200);
    expect(json.questions).toHaveLength(1);
    expect(Object.keys(json.questions[0]).sort()).toEqual(
      ["askedAt", "id", "open", "question", "reply", "repliedAt", "stepId"].sort(),
    );
  });

  async function getQuestions(id: number): Promise<any[]> {
    const res = await fetch(`http://127.0.0.1:${server.port}/api/runs/${id}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    return ((await res.json()) as any).questions;
  }

  it("marks the question of the asked step on a waiting run as open", async () => {
    expect((await getQuestions(runId)).map((q) => q.open)).toEqual([true]);
  });

  it("marks the question of an asked verify step as open, and an earlier implement question as not", async () => {
    store.answerQuestion(store.listQuestions(runId)[0]!.id, "sqlite");
    store.createStep({ runId, role: "implement", state: "done" });
    const verify = store.createStep({ runId, role: "verify", state: "asked" });
    store.addQuestion({ runId, stepId: verify.id, question: "which user?" });
    expect((await getQuestions(runId)).map((q) => [q.question, q.open])).toEqual([
      ["which db?", false],
      ["which user?", true],
    ]);
  });

  it("marks an answered question as not open", async () => {
    store.answerQuestion(store.listQuestions(runId)[0]!.id, "sqlite");
    expect((await getQuestions(runId)).map((q) => q.open)).toEqual([false]);
  });

  it("marks questions as not open when the run is not waiting or the step is failed or blocked", async () => {
    const project = store.upsertProject({ mainPath: "/p/b", slug: "b", enabled: true });
    for (const [runState, stepState] of [
      ["blocked", "asked"],
      ["awaiting-human", "failed"],
      ["awaiting-human", "blocked"],
    ] as const) {
      const other = store.createRun({ projectId: project.id, taskId: `T-${runState}-${stepState}`, state: runState, factoryVersion: "t" });
      const step = store.createStep({ runId: other.id, role: "implement", state: stepState });
      store.addQuestion({ runId: other.id, stepId: step.id, question: "q?" });
      expect((await getQuestions(other.id)).map((q) => q.open)).toEqual([false]);
    }
  });

  it.each([
    [REPLY_ERROR_CODE.emptyReply, 400],
    [REPLY_ERROR_CODE.notFound, 404],
    [REPLY_ERROR_CODE.notWaiting, 409],
    [REPLY_ERROR_CODE.noOpenQuestion, 409],
    [REPLY_ERROR_CODE.stopping, 503],
  ] as const)("maps engine error %s to %i", async (code, status) => {
    replyImpl = async () => {
      throw new ReplyError(code, `refused: ${code}`);
    };
    const res = await post(`/api/runs/${runId}/reply`, JSON.stringify({ text: "x" }));
    expect(res.status).toBe(status);
    expect(res.json).toEqual({ error: { code, message: `refused: ${code}` } });
  });

  it("rejects bad ids, non-JSON and missing or non-string text with 400", async () => {
    for (const body of ["not json", "{}", JSON.stringify({ text: 5 }), "null"]) {
      const res = await post(`/api/runs/${runId}/reply`, body);
      expect(res.status).toBe(400);
      expect(res.json.error.code).toBe("bad-request");
    }
    const badId = await post("/api/runs/abc/reply", JSON.stringify({ text: "x" }));
    expect(badId.status).toBe(400);
    expect(badId.json.error.code).toBe("invalid-run-id");
    expect(calls).toEqual([]);
  });

  it("answers 413 for a body over the limit", async () => {
    const res = await post(`/api/runs/${runId}/reply`, JSON.stringify({ text: "x".repeat(MAX_REPLY_BODY_BYTES) }));
    expect(res.status).toBe(413);
    expect(res.json.error.code).toBe("payload-too-large");
    expect(calls).toEqual([]);
  });

  it("answers 401 without a token and 403 without an Origin", async () => {
    const origin = `http://127.0.0.1:${server.port}`;
    const url = `${origin}/api/runs/${runId}/reply`;
    const body = JSON.stringify({ text: "x" });
    expect((await fetch(url, { method: "POST", headers: { origin }, body })).status).toBe(401);
    expect((await fetch(url, { method: "POST", headers: { authorization: `Bearer ${token}` }, body })).status).toBe(403);
    expect(calls).toEqual([]);
  });

  it("answers 405 to GET on the reply path", async () => {
    const res = await fetch(`http://127.0.0.1:${server.port}/api/runs/${runId}/reply`, {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(405);
  });
});
