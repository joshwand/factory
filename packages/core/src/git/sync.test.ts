import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { gitIn, makeGitRepo } from "../watcher/test-helpers.js";
import { git } from "./exec.js";
import { filesWithConflictMarkers, mergeBaseIntoBranch, mergeInProgress, unmergedPaths } from "./sync.js";
import { createRunWorktree, mergeRun, type MergeCheckResult } from "./worktrees.js";
import { CONFLICT_MARKER_PATTERN } from "../engine/constants.js";

let repo: string;
let home: string;
let worktree: string;
let branch: string;

const commit = async (dir: string, file: string, text: string): Promise<void> => {
  await writeFile(join(dir, file), text);
  await gitIn(dir, "add", file);
  await gitIn(dir, "commit", "-q", "-m", `change ${file}`);
};

beforeEach(async () => {
  repo = await makeGitRepo("factory-sync-repo-");
  home = await mkdtemp(join(tmpdir(), "factory-sync-home-"));
  const wt = await createRunWorktree({ mainCheckout: repo, factoryHome: home, projectSlug: "p", taskId: "TASK-1", runNumber: 1, baseBranch: "main" });
  worktree = wt.path;
  branch = wt.branch;
});

afterEach(async () => {
  await rm(repo, { recursive: true, force: true });
  await rm(home, { recursive: true, force: true });
});

const sync = () => mergeBaseIntoBranch({ worktreePath: worktree, targetBranch: "main", message: "Merge main" });

describe("mergeBaseIntoBranch", () => {
  it("reports unchanged when base has nothing new, even when the branch has its own commits", async () => {
    await commit(worktree, "own.txt", "own\n");
    const head = (await git(worktree, ["rev-parse", "HEAD"])).trim();
    expect(await sync()).toMatchObject({ status: "unchanged" });
    expect((await git(worktree, ["rev-parse", "HEAD"])).trim()).toBe(head);
  });

  it("makes a merge commit even when the branch has no commits of its own", async () => {
    await commit(repo, "base.txt", "base\n");
    const result = await sync();
    expect(result.status).toBe("merged");
    expect((await git(worktree, ["rev-list", "--parents", "-n", "1", "HEAD"])).trim().split(" ")).toHaveLength(3);
    expect(await sync()).toMatchObject({ status: "unchanged" });
  });

  it("stops on a conflict, leaving markers and listing the files", async () => {
    await commit(worktree, "a.txt", "mine\n");
    await commit(repo, "a.txt", "theirs\n");
    const result = await sync();
    expect(result).toMatchObject({ status: "conflict", files: ["a.txt"] });
    expect(await mergeInProgress(worktree)).toBe(true);
    expect(await unmergedPaths(worktree)).toEqual(["a.txt"]);
    expect(await filesWithConflictMarkers(worktree, ["a.txt", "gone.txt"], CONFLICT_MARKER_PATTERN)).toEqual(["a.txt"]);
  });

  it("throws, without a conflict list, when local edits block the merge", async () => {
    await commit(worktree, "a.txt", "mine\n");
    await commit(repo, "a.txt", "theirs\n");
    await gitIn(worktree, "merge", "--abort").catch(() => undefined);
    await writeFile(join(worktree, "a.txt"), "dirty edit\n");
    await expect(sync()).rejects.toThrow(/git merge of main failed/);
  });
});

describe("approve-time check after a sync (TASK-64 merge step)", () => {
  const options = (checks: string[]) => ({
    mainCheckout: repo,
    factoryHome: home,
    branch,
    baseBranch: "main",
    targetBranch: "main",
    message: "Merge run",
    checkMerged: async (): Promise<MergeCheckResult> => {
      checks.push("ran");
      return { passed: true };
    },
  });

  it("does not run the merge-time check for a branch synced to the base tip", async () => {
    await commit(worktree, "own.txt", "own\n");
    await commit(repo, "base.txt", "base\n");
    await sync();
    const checks: string[] = [];
    const result = await mergeRun(options(checks));
    expect(result).toMatchObject({ status: "merged", checked: false });
    expect(checks).toEqual([]);
  });

  it("runs the merge-time check when base moved after the last sync", async () => {
    await commit(worktree, "own.txt", "own\n");
    await commit(repo, "base.txt", "base\n");
    await sync();
    await commit(repo, "base2.txt", "more base\n");
    const checks: string[] = [];
    const result = await mergeRun(options(checks));
    expect(result).toMatchObject({ status: "merged", checked: true });
    expect(checks).toEqual(["ran"]);
  });

  it("runs the merge-time check for a branch never synced after base moved", async () => {
    await commit(worktree, "own.txt", "own\n");
    await commit(repo, "base.txt", "base\n");
    const checks: string[] = [];
    expect(await mergeRun(options(checks))).toMatchObject({ checked: true });
  });
});
