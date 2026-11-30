import { readFileSync } from "node:fs";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Store } from "../store/index.js";
import { WatcherManager } from "./manager.js";
import { makeGitRepo, testConfig, waitFor } from "./test-helpers.js";

/**
 * A stand-in for the backlog CLI: emits one task list for the project it runs in (read
 * from FAKE_TASKS) and then idles like `--watch`. A second invocation after exit
 * counts the restart.
 */
const FAKE_BACKLOG = `#!${process.execPath}
const { appendFileSync } = require("node:fs");
appendFileSync(process.env.FAKE_LOG, process.cwd() + "\\n");
const tasks = JSON.parse(process.env.FAKE_TASKS ?? "[]");
process.stdout.write(JSON.stringify({ schemaVersion: 1, kind: "task-list", tasks }, null, 2) + "\\n");
if (process.env.FAKE_EXIT === "1") process.exit(1);
setInterval(() => {}, 1000);
`;

let dir: string;
let store: Store;
let manager: WatcherManager;
let repos: string[];
let fake: string;
let log: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "factory-manager-"));
  fake = join(dir, "fake-backlog");
  log = join(dir, "log.txt");
  await writeFile(fake, FAKE_BACKLOG);
  await chmod(fake, 0o755);
  await writeFile(log, "");
  process.env.FAKE_LOG = log;
  process.env.FAKE_TASKS = JSON.stringify([
    { id: "TASK-1", title: "One", status: "To Do", assignees: ["@factory"], labels: [], dependencies: [] },
  ]);
  delete process.env.FAKE_EXIT;
  store = Store.open(":memory:");
  repos = [await makeGitRepo(), await makeGitRepo()];
  manager = new WatcherManager({ store, factoryVersion: "v1", backlogExecutable: fake, restartBaseMs: 20, restartMaxMs: 40 });
});

afterEach(async () => {
  await manager.stopAll();
  store.close();
  for (const p of [dir, ...repos]) await rm(p, { recursive: true, force: true });
  delete process.env.FAKE_LOG;
  delete process.env.FAKE_TASKS;
  delete process.env.FAKE_EXIT;
});

const queued = (path: string) => {
  const project = store.getProjectByPath(path);
  return project ? store.listRuns({ projectId: project.id, state: "queued" }) : [];
};

describe("WatcherManager", () => {
  it("starts watchers for added projects, queueing runs from current state, and stops removed ones", async () => {
    const [a, b] = repos as [string, string];
    await manager.sync([{ path: a, config: testConfig() }]);
    expect(manager.watchedPaths).toEqual([a]);
    await waitFor(() => queued(a).length === 1);

    // Project added at runtime: its current state is evaluated too.
    await manager.sync([
      { path: a, config: testConfig() },
      { path: b, config: testConfig() },
    ]);
    expect(manager.watchedPaths.sort()).toEqual([a, b].sort());
    await waitFor(() => queued(b).length === 1);

    // Project removed at runtime: its watcher stops, the other keeps running.
    const removed = manager.getWatcher(a)!;
    await manager.sync([{ path: b, config: testConfig() }]);
    expect(manager.watchedPaths).toEqual([b]);
    expect(removed.running).toBe(false);
    expect(manager.getWatcher(b)!.running).toBe(true);

    await manager.sync([]);
    expect(manager.watchedPaths).toEqual([]);
  });

  it("does not start a second watcher for a project already watched", async () => {
    const [a] = repos as [string, string];
    await manager.sync([{ path: a, config: testConfig() }]);
    await waitFor(() => queued(a).length === 1);
    const watcher = manager.getWatcher(a);
    await manager.sync([{ path: a, config: testConfig() }]);
    expect(manager.getWatcher(a)).toBe(watcher);
  });

  it("restarts the child with backoff when it exits", async () => {
    const [a] = repos as [string, string];
    process.env.FAKE_EXIT = "1";
    await manager.sync([{ path: a, config: testConfig() }]);
    await waitFor(() => readFileSync(log, "utf8").split("\n").filter(Boolean).length >= 3);
  });

  it("reports running while the child is alive, down while it is restarting, not-watched otherwise", async () => {
    const [a, b] = repos as [string, string];
    expect(manager.statusOf(a)).toBe("not-watched");
    await manager.sync([{ path: a, config: testConfig() }]);
    expect(manager.statusOf(a)).toBe("running");
    expect(manager.statusOf(b)).toBe("not-watched");

    const watcher = manager.getWatcher(a)!;
    await manager.sync([]);
    expect(manager.statusOf(a)).toBe("not-watched");
    expect(watcher.childAlive).toBe(false);
  });

  it("reports down once the child has exited and is waiting to restart", async () => {
    const [a] = repos as [string, string];
    process.env.FAKE_EXIT = "1";
    manager = new WatcherManager({ store, factoryVersion: "v1", backlogExecutable: fake, restartBaseMs: 60_000, restartMaxMs: 60_000 });
    await manager.sync([{ path: a, config: testConfig() }]);
    await waitFor(() => manager.statusOf(a) === "down");
    expect(manager.getWatcher(a)!.running).toBe(true);
  });
});
