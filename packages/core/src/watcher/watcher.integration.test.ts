import { execFile } from "node:child_process";
import { rm } from "node:fs/promises";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveBacklogExecutable } from "../backlog/exec.js";
import { Store } from "../store/index.js";
import { WatcherManager } from "./manager.js";
import { envFor, gitIn, makeGitRepo, testConfig, waitFor } from "./test-helpers.js";

const run = promisify(execFile);
const executable = resolveBacklogExecutable();

let repo: string;
let store: Store;
let manager: WatcherManager;

const backlog = (...args: string[]) => run(executable, args, { cwd: repo, env: envFor(repo) });

beforeAll(async () => {
  repo = await makeGitRepo("factory-watch-int-");
  await backlog("init", "--defaults", "--agent-instructions", "none", "--auto-open-browser", "false", "demo");
  await gitIn(repo, "add", "-A");
  await gitIn(repo, "commit", "-q", "--allow-empty", "-m", "backlog init");
  await backlog("task", "create", "Watched task");
  store = Store.open(":memory:");
  manager = new WatcherManager({ store, factoryVersion: "v1" });
}, 60_000);

afterAll(async () => {
  await manager?.stopAll();
  store?.close();
  if (repo) await rm(repo, { recursive: true, force: true });
});

describe("watcher against the real backlog --watch child", () => {
  it("sees the initial list, then status, assignee and rename edits made through the CLI", async () => {
    await manager.sync([{ path: repo, config: testConfig() }]);
    const project = store.getProjectByPath(repo)!;
    const kinds = () => store.listEvents({ projectId: project.id }).map((e) => e.kind);

    await waitFor(() => kinds().includes("task.created"));
    expect(store.listTaskSnapshots(project.id).map((s) => s.title)).toEqual(["Watched task"]);

    await backlog("task", "edit", "1", "-s", "In Progress");
    await waitFor(() => kinds().includes("task.statusChanged"));
    const status = store.listEvents({ projectId: project.id }).find((e) => e.kind === "task.statusChanged")!;
    expect(status).toMatchObject({ taskId: "TASK-1", payload: { from: "To Do", to: "In Progress" } });

    await backlog("task", "edit", "1", "-a", "@factory");
    await waitFor(() => kinds().includes("task.assigneeChanged"));

    // Active with the trigger assignee and no factory run: warning, no run.
    expect(store.getTaskHold(project.id, "TASK-1")?.kind).toBe("active-without-run");
    expect(store.listRuns({ projectId: project.id })).toEqual([]);

    // A title change renames the task file; the id is stable, so no created/removed.
    const before = kinds().length;
    await backlog("task", "edit", "1", "-t", "Renamed task");
    await waitFor(() => store.listTaskSnapshots(project.id)[0]?.title === "Renamed task");
    expect(kinds().slice(before)).toEqual([]);
    expect(kinds().filter((k) => k === "task.created")).toHaveLength(1);
    expect(kinds()).not.toContain("task.removed");

    // Moving it into ready queues a run.
    await backlog("task", "edit", "1", "-s", "To Do");
    await waitFor(() => store.listRuns({ projectId: project.id, state: "queued" }).length === 1);
    expect(store.getTaskHold(project.id, "TASK-1")).toBeUndefined();
  }, 60_000);
});
