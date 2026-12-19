import path from "node:path";
import { ENGINE_EVENT, Store } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempHome, removeDir } from "../test-helpers.js";
import { generateToken } from "./auth.js";
import { type FactoryHttpServer, startHttpServer } from "./server.js";

let home: string;
let store: Store;
let server: FactoryHttpServer | undefined;
let token: string;
let runId: number;

async function getRun(): Promise<any> {
  const origin = `http://127.0.0.1:${server!.port}`;
  const res = await fetch(`${origin}/api/runs/${runId}`, { headers: { authorization: `Bearer ${token}`, origin } });
  return res.json();
}

beforeEach(async () => {
  home = await makeTempHome();
  store = Store.open(path.join(home, "state.db"));
  token = generateToken();
  const project = store.upsertProject({ mainPath: "/p/a", slug: "a", enabled: true });
  const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "awaiting-human", factoryVersion: "t" });
  runId = run.id;
  store.createStep({ runId, role: "implement", state: "done" });
  // A round stored before fix input became statements keeps its text; later rounds list statements and may carry a comment.
  const inputs = [
    [2, { text: "x", source: "verify" }],
    [3, { source: "review", statements: ["s4", "s5"] }],
    [4, { source: "human", statements: ["s4"], comment: "Rename it." }],
    [5, { source: "conflict", statements: ["s9"] }],
  ] as const;
  for (const [round, fix] of inputs) {
    store.appendEvent({
      projectId: project.id,
      taskId: "TASK-1",
      kind: ENGINE_EVENT.roundStarted,
      payload: { runId, round, from: "fix", fix },
    });
    store.updateRun(runId, { round });
    store.createStep({ runId, role: "fix", state: "done" });
  }
  server = await startHttpServer({ store, token, home, port: 0 });
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  store.close();
  await removeDir(home);
});

describe("GET /api/runs/:id fix steps", () => {
  it("names what started each fix round and leaves other steps without a source", async () => {
    const { steps } = await getRun();
    expect(steps.map((s: { role: string; fixSource: string | null }) => [s.role, s.fixSource])).toEqual([
      ["implement", null],
      ["fix", "verify"],
      ["fix", "review"],
      ["fix", "human"],
      ["fix", "conflict"],
    ]);
  });
});
