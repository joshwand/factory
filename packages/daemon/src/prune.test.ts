import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { realpath } from "node:fs/promises";
import path from "node:path";
import { Store } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_PRUNE_MAX_AGE_MS, DurationError, formatDuration, parseDuration, pruneWorktrees } from "./prune.js";
import { makeTempHome, removeDir } from "./test-helpers.js";

let home: string;
let store: Store;
let repo: string;
const DAY = 24 * 60 * 60 * 1000;

function git(...args: string[]): void {
  execFileSync("git", args, { cwd: repo, stdio: "ignore" });
}

beforeEach(async () => {
  home = await realpath(await makeTempHome());
  repo = path.join(home, "repo");
  execFileSync("git", ["init", "-q", "-b", "main", repo]);
  git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "init");
  store = Store.open(path.join(home, "state.db"));
});
afterEach(async () => {
  store.close();
  await removeDir(home);
});

function seedRun(taskId: string, state: string, ageMs: number): string {
  const worktree = path.join(home, `wt-${taskId}`);
  const branch = `factory/${taskId}-r1`;
  git("worktree", "add", "-q", "-b", branch, worktree);
  const project = store.getProjectByPath(repo) ?? store.upsertProject({ mainPath: repo, slug: "r" });
  const run = store.createRun({
    projectId: project.id,
    taskId,
    state,
    factoryVersion: "t",
    branch,
    worktreePath: worktree,
  });
  store.db.prepare("UPDATE runs SET updated_at = ? WHERE id = ?").run(Date.now() - ageMs, run.id);
  return worktree;
}

describe("pruneWorktrees", () => {
  it("removes only old aborted or blocked runs, using updated_at", async () => {
    const oldAborted = seedRun("T-1", "aborted", 8 * DAY);
    const newAborted = seedRun("T-2", "aborted", 1 * DAY);
    const oldDone = seedRun("T-3", "done", 30 * DAY);
    const pruned = await pruneWorktrees(store, DEFAULT_PRUNE_MAX_AGE_MS);
    expect(pruned.map((r) => r.worktreePath)).toEqual([oldAborted]);
    expect(existsSync(oldAborted)).toBe(false);
    expect(existsSync(newAborted)).toBe(true);
    expect(existsSync(oldDone)).toBe(true);
  });

  it("honours a shorter max age", async () => {
    const wt = seedRun("T-4", "aborted", 2 * DAY);
    const pruned = await pruneWorktrees(store, parseDuration("1d"));
    expect(pruned).toHaveLength(1);
    expect(existsSync(wt)).toBe(false);
  });
});

describe("parseDuration", () => {
  it("parses units and rejects garbage", () => {
    expect(parseDuration("12h")).toBe(12 * 3_600_000);
    expect(parseDuration("2w")).toBe(14 * DAY);
    expect(() => parseDuration("soon")).toThrow(/invalid duration/);
    expect(() => parseDuration("soon")).toThrow(DurationError);
  });
});

describe("formatDuration", () => {
  it("uses the largest unit that divides exactly, and round-trips through parseDuration", () => {
    expect(formatDuration(30 * 60_000)).toBe("30m");
    expect(formatDuration(36 * 3_600_000)).toBe("36h");
    expect(formatDuration(14 * DAY)).toBe("2w");
    expect(formatDuration(1500)).toBe("1500ms");
    for (const text of ["30m", "12h", "3d", "2w", "45s"]) expect(formatDuration(parseDuration(text))).toBe(text);
  });
});
