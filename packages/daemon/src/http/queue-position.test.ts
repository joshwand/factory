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

async function get(url: string): Promise<any> {
  const res = await fetch(`http://127.0.0.1:${server.port}${url}`, { headers: { authorization: `Bearer ${token}` } });
  return res.json();
}

describe("queuePosition in run summaries", () => {
  it("numbers queued runs by task priority, then ordinal, then run id, and is null for other states", async () => {
    const project = store.upsertProject({ mainPath: "/p/a", slug: "a", enabled: true });
    const snapshot = (taskId: string, raw: object) =>
      store.upsertTaskSnapshot({ projectId: project.id, taskId, status: "To Do", assignees: [], title: taskId, raw });
    snapshot("TASK-1", { priority: "low" });
    snapshot("TASK-2", { priority: "high", ordinal: 5 });
    snapshot("TASK-3", { priority: "high", ordinal: 1 });
    const make = (taskId: string, state: string) => store.createRun({ projectId: project.id, taskId, state, factoryVersion: "t" });
    const low = make("TASK-1", "queued");
    const highLate = make("TASK-2", "queued");
    const highEarly = make("TASK-3", "queued");
    const running = make("TASK-4", "implement");

    const { runs } = await get("/api/runs");
    const position = (id: number) => runs.find((r: any) => r.id === id).queuePosition;
    expect(position(highEarly.id)).toBe(1);
    expect(position(highLate.id)).toBe(2);
    expect(position(low.id)).toBe(3);
    expect(position(running.id)).toBeNull();

    const detail = await get(`/api/runs/${low.id}`);
    expect(detail.run.queuePosition).toBe(3);
  });
});
