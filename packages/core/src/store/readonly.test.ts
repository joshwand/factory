import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MIGRATIONS } from "./migrations.js";
import { ReadOnlyDatabaseError, listActiveWork, openDatabaseReadOnly } from "./readonly.js";
import { DatabaseSync } from "./sqlite.js";
import { Store } from "./store.js";

let dir: string;
let dbPath: string;
beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "factory-readonly-"));
  dbPath = path.join(dir, "state.db");
});
afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("openDatabaseReadOnly", () => {
  it("refuses a missing file without creating it", () => {
    expect(() => openDatabaseReadOnly(dbPath)).toThrow(ReadOnlyDatabaseError);
    expect(() => openDatabaseReadOnly(dbPath)).toThrow(/does not exist/);
    expect(existsSync(dbPath)).toBe(false);
  });

  it("refuses an unmigrated database and leaves it unmigrated", () => {
    new DatabaseSync(dbPath).close();
    expect(() => openDatabaseReadOnly(dbPath)).toThrow(/schema version 0; this build understands 1 to/);
    const db = new DatabaseSync(dbPath);
    expect((db.prepare("PRAGMA user_version").get() as { user_version: number }).user_version).toBe(0);
    db.close();
  });

  it("refuses a schema newer than this build", () => {
    Store.open(dbPath).close();
    const db = new DatabaseSync(dbPath);
    db.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`);
    db.close();
    expect(() => openDatabaseReadOnly(dbPath)).toThrow(new RegExp(`schema version ${MIGRATIONS.length + 1}`));
  });

  it("cannot write", () => {
    Store.open(dbPath).close();
    const db = openDatabaseReadOnly(dbPath);
    try {
      expect(() => db.exec("DELETE FROM runs")).toThrow();
    } finally {
      db.close();
    }
  });
});

describe("listActiveWork", () => {
  it("lists running steps, then mid-flight runs without a running step, and ignores idle runs", () => {
    const store = Store.open(dbPath);
    const project = store.upsertProject({ mainPath: "/tmp/p", slug: "p" });
    const running = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "implement", factoryVersion: "t" });
    store.createStep({ runId: running.id, role: "implement", state: "running", startedAt: 1 });
    const between = store.createRun({ projectId: project.id, taskId: "TASK-2", state: "worktree", factoryVersion: "t" });
    store.createStep({ runId: between.id, role: "claim", state: "done", startedAt: 1 });
    const fixing = store.createRun({ projectId: project.id, taskId: "TASK-6", state: "fix", factoryVersion: "t" });
    store.createRun({ projectId: project.id, taskId: "TASK-3", state: "queued", factoryVersion: "t" });
    store.createRun({ projectId: project.id, taskId: "TASK-4", state: "awaiting-human", factoryVersion: "t" });
    store.createRun({ projectId: project.id, taskId: "TASK-5", state: "done", factoryVersion: "t" });
    store.close();

    const db = openDatabaseReadOnly(dbPath);
    try {
      expect(listActiveWork(db)).toEqual([
        { runId: running.id, taskId: "TASK-1", activity: "implement" },
        { runId: between.id, taskId: "TASK-2", activity: "run state worktree" },
        { runId: fixing.id, taskId: "TASK-6", activity: "run state fix" },
      ]);
    } finally {
      db.close();
    }
  });
});
