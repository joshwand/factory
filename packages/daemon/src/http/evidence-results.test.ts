import path from "node:path";
import { Store } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempHome, removeDir } from "../test-helpers.js";
import { generateToken } from "./auth.js";
import { type FactoryHttpServer, startHttpServer } from "./server.js";

let home: string;
let store: Store;
let server: FactoryHttpServer;
let token: string;

beforeEach(async () => {
  home = await makeTempHome();
  store = Store.open(path.join(home, "state.db"));
  token = generateToken();
  server = await startHttpServer({ store, token, home, port: 0 });
});

afterEach(async () => {
  await server.close();
  store.close();
  await removeDir(home);
});

async function getRun(id: number): Promise<{ status: number; json: any }> {
  const res = await fetch(`http://127.0.0.1:${server.port}/api/runs/${id}`, { headers: { authorization: `Bearer ${token}` } });
  return { status: res.status, json: await res.json() };
}

describe("GET /api/runs/:id evidence results", () => {
  it("carries the stored results in order, with their artifacts", async () => {
    const project = store.upsertProject({ mainPath: "/p/a", slug: "a", enabled: true });
    const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "awaiting-human", factoryVersion: "t" });
    store.replaceEvidenceResults(run.id, [
      { kind: "ac", number: 1, name: null, text: "It works", result: "pass", artifacts: ["tests/out.log"], note: "ran" },
      { kind: "check", number: null, name: "lint", text: "lint", result: "fail", artifacts: [], note: "bad" },
    ]);
    const { status, json } = await getRun(run.id);
    expect(status).toBe(200);
    expect(json.evidenceResults).toMatchObject([
      { kind: "ac", number: 1, text: "It works", result: "pass", artifacts: ["tests/out.log"], note: "ran", ordinal: 1 },
      { kind: "check", number: null, name: "lint", result: "fail", artifacts: [], note: "bad", ordinal: 2 },
    ]);
  });

  it("carries an empty list for a run without evidence, and does not expose step output", async () => {
    const project = store.upsertProject({ mainPath: "/p/a", slug: "a", enabled: true });
    const run = store.createRun({ projectId: project.id, taskId: "TASK-2", state: "implement", factoryVersion: "t" });
    const step = store.createStep({ runId: run.id, role: "verify", state: "done" });
    store.saveStepOutput(step.id, { writeUp: "x" });
    const { json } = await getRun(run.id);
    expect(json.evidenceResults).toEqual([]);
    expect(Object.keys(json.steps[0])).not.toContain("output");
  });
});
