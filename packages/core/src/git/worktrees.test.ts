import { mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { chmod } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { KeyedMutex } from "../util/keyed-mutex.js";
import { git } from "./exec.js";
import {
  createRunWorktree,
  diffRun,
  findMergeCommit,
  finishFeatureBranch,
  getMainCheckoutStatus,
  listUncommittedChanges,
  MAX_MERGE_BUILDS,
  mergeRun,
  removeStaleMergeWorktrees,
  pruneRunWorktrees,
  removeRunWorktree,
  type RunWorktree,
} from "./worktrees.js";

let sandbox: string;
let repo: string;
let factoryHome: string;

async function commitFile(cwd: string, file: string, content: string, message: string): Promise<void> {
  await writeFile(path.join(cwd, file), content);
  await git(cwd, ["add", file]);
  await git(cwd, ["commit", "-q", "-m", message]);
}

async function exists(p: string): Promise<boolean> {
  return stat(p).then(
    () => true,
    () => false,
  );
}

async function branches(): Promise<string[]> {
  const out = await git(repo, ["branch", "--format=%(refname:short)"]);
  return out.split("\n").filter(Boolean);
}

const create = (runNumber = 1, taskId = "TASK-1"): Promise<RunWorktree> =>
  createRunWorktree({ mainCheckout: repo, factoryHome, projectSlug: "proj", taskId, runNumber, baseBranch: "main" });

const merge = (branch = "factory/TASK-1-r1") =>
  mergeRun({ mainCheckout: repo, factoryHome, branch, baseBranch: "main", targetBranch: "main", message: "Merge TASK-1" });

beforeEach(async () => {
  sandbox = await realpath(await mkdtemp(path.join(tmpdir(), "factory-git-")));
  repo = path.join(sandbox, "repo");
  factoryHome = path.join(sandbox, "home");
  await git(sandbox, ["init", "-q", "-b", "main", repo]);
  await git(repo, ["config", "user.name", "Test"]);
  await git(repo, ["config", "user.email", "test@example.com"]);
  await git(repo, ["config", "commit.gpgsign", "false"]);
  await commitFile(repo, "a.txt", "one\ntwo\nthree\n", "initial");
});

afterEach(async () => {
  await rm(sandbox, { recursive: true, force: true });
});

const FEATURE = "feature/TASK-9";

const createOnFeature = (runNumber = 1, taskId = "TASK-9.1"): Promise<RunWorktree> =>
  createRunWorktree({ mainCheckout: repo, factoryHome, projectSlug: "proj", taskId, runNumber, baseBranch: "main", targetBranch: FEATURE });

const mergeIntoFeature = (branch: string, extra: Partial<Parameters<typeof mergeRun>[0]> = {}) =>
  mergeRun({ mainCheckout: repo, factoryHome, branch, baseBranch: "main", targetBranch: FEATURE, message: "Merge TASK-9.1", ...extra });

const revParse = async (ref: string): Promise<string> => (await git(repo, ["rev-parse", ref])).trim();

describe("feature branch targets", () => {
  it("creates the feature branch from base when missing and branches the run from it", async () => {
    const base = await revParse("main");
    const wt = await createOnFeature();
    expect(await revParse(FEATURE)).toBe(base);
    expect(wt.baseSha).toBe(base);
    expect((await branches())).toContain(FEATURE);
  });

  it("uses an existing feature branch as it is, even when base has moved on", async () => {
    await git(repo, ["branch", FEATURE]);
    await commitFile(repo, "later.txt", "x\n", "base moves");
    const featureTip = await revParse(FEATURE);
    const wt = await createOnFeature();
    expect(wt.baseSha).toBe(featureTip);
    expect(await revParse(FEATURE)).toBe(featureTip);
    expect(await exists(path.join(wt.path, "later.txt"))).toBe(false);
  });

  it("merges into the feature branch without touching main or its checkout, even when the checkout is dirty", async () => {
    const wt = await createOnFeature();
    await commitFile(wt.path, "b.txt", "first\n", "first");
    await writeFile(path.join(repo, "a.txt"), "dirty\n");
    const mainBefore = await revParse("main");
    const result = await mergeIntoFeature(wt.branch);
    expect(result).toMatchObject({ status: "merged" });
    if (result.status !== "merged") return;
    expect(await revParse(FEATURE)).toBe(result.mergeSha);
    expect(await revParse("main")).toBe(mainBefore);
    expect(await readFile(path.join(repo, "a.txt"), "utf8")).toBe("dirty\n");
    expect(await exists(path.join(repo, "b.txt"))).toBe(false);
  });

  it("builds the second subtask on the first one's merge and keeps both merges in the feature log", async () => {
    const first = await createOnFeature(1, "TASK-9.1");
    await commitFile(first.path, "one.txt", "1\n", "one");
    await mergeIntoFeature(first.branch);
    const second = await createOnFeature(1, "TASK-9.2");
    expect(await exists(path.join(second.path, "one.txt"))).toBe(true);
    await commitFile(second.path, "two.txt", "2\n", "two");
    expect((await mergeIntoFeature(second.branch, { message: "Merge TASK-9.2" })).status).toBe("merged");
    const log = await git(repo, ["log", "--first-parent", "--format=%s", FEATURE]);
    expect(log.split("\n")).toEqual(expect.arrayContaining(["Merge TASK-9.1", "Merge TASK-9.2"]));
  });

  it("refuses while the feature branch is checked out in the main checkout, naming the worktree", async () => {
    const wt = await createOnFeature();
    await commitFile(wt.path, "b.txt", "first\n", "first");
    await git(repo, ["checkout", "-q", FEATURE]);
    const tip = await revParse(FEATURE);
    const result = await mergeIntoFeature(wt.branch);
    expect(result).toMatchObject({ status: "waiting", reason: "target-checked-out", worktree: repo });
    expect(await revParse(FEATURE)).toBe(tip);
  });

  it("refuses while the feature branch is checked out in a linked worktree", async () => {
    const wt = await createOnFeature();
    await commitFile(wt.path, "b.txt", "first\n", "first");
    const other = path.join(sandbox, "other");
    await git(repo, ["worktree", "add", other, FEATURE]);
    const result = await mergeIntoFeature(wt.branch);
    expect(result).toMatchObject({ status: "waiting", reason: "target-checked-out", worktree: other });
  });

  it("rebuilds when the feature branch moves during the merge-time check, and runs the check only when it had moved", async () => {
    const wt = await createOnFeature();
    await commitFile(wt.path, "b.txt", "mine\n", "mine");
    const other = await createOnFeature(1, "TASK-9.2");
    await commitFile(other.path, "c.txt", "theirs\n", "theirs");
    await mergeIntoFeature(other.branch, { message: "Merge TASK-9.2" });
    let checks = 0;
    const result = await mergeIntoFeature(wt.branch, {
      checkMerged: async ({ worktreePath }) => {
        checks++;
        expect(await exists(path.join(worktreePath, "c.txt"))).toBe(true);
        if (checks === 1) {
          const third = await createOnFeature(1, "TASK-9.3");
          await commitFile(third.path, "d.txt", "third\n", "third");
          await mergeIntoFeature(third.branch, { message: "Merge TASK-9.3" });
        }
        return { passed: true };
      },
    });
    expect(checks).toBe(2);
    expect(result).toMatchObject({ status: "merged", checked: true });
    const files = await git(repo, ["ls-tree", "-r", "--name-only", FEATURE]);
    expect(files).toContain("d.txt");
    expect(files).toContain("b.txt");
  });

  it("finds the merge commit on the feature branch after the run branch is gone", async () => {
    const wt = await createOnFeature();
    await commitFile(wt.path, "b.txt", "first\n", "first");
    const result = await mergeIntoFeature(wt.branch);
    if (result.status !== "merged") throw new Error("not merged");
    expect(await findMergeCommit({ mainCheckout: repo, targetBranch: FEATURE, branch: wt.branch, limit: 10 })).toBe(result.mergeSha);
  });

  it("diffs a merged run after the feature and run branches are deleted", async () => {
    const wt = await createOnFeature();
    await commitFile(wt.path, "b.txt", "first\n", "first");
    const result = await mergeIntoFeature(wt.branch);
    if (result.status !== "merged") throw new Error("not merged");
    await removeRunWorktree({ mainCheckout: repo, worktreePath: wt.path, branch: wt.branch });
    await git(repo, ["branch", "-D", FEATURE]);
    const diff = await diffRun({
      mainCheckout: repo,
      branch: wt.branch,
      targetBranch: FEATURE,
      baseSha: wt.baseSha,
      headCommit: `${result.mergeSha}^2`,
    });
    expect(diff.files.map((f) => f.path)).toEqual(["b.txt"]);
  });
});

describe("feature merge run worktree and close-out", () => {
  it("branches from the feature tip while baseSha stays the target tip", async () => {
    await git(repo, ["branch", FEATURE]);
    await git(repo, ["checkout", "-q", FEATURE]);
    await commitFile(repo, "sub.txt", "sub\n", "subtask work");
    await git(repo, ["checkout", "-q", "main"]);
    const wt = await createRunWorktree({
      mainCheckout: repo, factoryHome, projectSlug: "proj", taskId: "TASK-9", runNumber: 1, baseBranch: "main", startBranch: FEATURE,
    });
    expect(wt.baseSha).toBe(await revParse("main"));
    expect(await revParse(wt.branch)).toBe(await revParse(FEATURE));
  });

  it("starts from the target tip when the feature branch does not exist", async () => {
    const wt = await createRunWorktree({
      mainCheckout: repo, factoryHome, projectSlug: "proj", taskId: "TASK-9", runNumber: 1, baseBranch: "main", startBranch: FEATURE,
    });
    expect(await revParse(wt.branch)).toBe(await revParse("main"));
  });

  it("deletes a contained feature branch, keeps one with unmerged commits and reports a missing one", async () => {
    await git(repo, ["branch", FEATURE]);
    const tip = await revParse("main");
    expect(await finishFeatureBranch({ mainCheckout: repo, featureBranch: FEATURE, mergeSha: tip, limit: 10 })).toEqual({ status: "deleted" });
    expect(await branches()).not.toContain(FEATURE);
    expect(await finishFeatureBranch({ mainCheckout: repo, featureBranch: FEATURE, mergeSha: tip, limit: 10 })).toEqual({ status: "missing" });
    await git(repo, ["branch", FEATURE]);
    await git(repo, ["checkout", "-q", FEATURE]);
    await commitFile(repo, "late.txt", "late\n", "late commit");
    await git(repo, ["checkout", "-q", "main"]);
    const kept = await finishFeatureBranch({ mainCheckout: repo, featureBranch: FEATURE, mergeSha: tip, limit: 10 });
    expect(kept).toMatchObject({ status: "kept" });
    expect((kept as { unmerged: string[] }).unmerged[0]).toContain("late commit");
    expect(await branches()).toContain(FEATURE);
  });

  it("findMergeCommit returns the target tip when the branch is already deleted", async () => {
    expect(await findMergeCommit({ mainCheckout: repo, targetBranch: "main", branch: "feature/gone", limit: 10 })).toBe(await revParse("main"));
  });
});

describe("createRunWorktree", () => {
  it("creates a linked worktree on a new branch from base and returns the base sha", async () => {
    const base = (await git(repo, ["rev-parse", "main"])).trim();
    const wt = await create(2, "TASK-7");
    expect(wt.branch).toBe("factory/TASK-7-r2");
    expect(wt.path).toBe(path.join(factoryHome, "worktrees", "proj", "TASK-7-r2"));
    expect(wt.baseSha).toBe(base);
    expect((await git(wt.path, ["rev-parse", "--abbrev-ref", "HEAD"])).trim()).toBe("factory/TASK-7-r2");
    expect((await git(wt.path, ["rev-parse", "HEAD"])).trim()).toBe(base);
    expect(await git(repo, ["worktree", "list", "--porcelain"])).toContain(wt.path);
  });
});

describe("createRunWorktree when the run branch already exists", () => {
  it("reuses a branch left without a worktree, linking it at the run's path with the original fork point", async () => {
    const base = (await git(repo, ["rev-parse", "main"])).trim();
    await git(repo, ["branch", "factory/TASK-8-r1", "main"]);
    await commitFile(repo, "later.txt", "base moved\n", "base moves on");
    const wt = await create(1, "TASK-8");
    expect(wt.branch).toBe("factory/TASK-8-r1");
    expect(wt.baseSha).toBe(base);
    expect((await git(wt.path, ["rev-parse", "--abbrev-ref", "HEAD"])).trim()).toBe("factory/TASK-8-r1");
  });

  it("returns the existing worktree when the branch is already linked at the run's path, keeping its commits", async () => {
    const first = await create(1, "TASK-9");
    await commitFile(first.path, "work.txt", "partial work\n", "partial work");
    const tip = (await git(first.path, ["rev-parse", "HEAD"])).trim();
    const again = await create(1, "TASK-9");
    expect(again).toEqual(first);
    expect((await git(again.path, ["rev-parse", "HEAD"])).trim()).toBe(tip);
  });

  it("relinks the branch when its worktree folder was deleted, keeping its commits", async () => {
    const first = await create(1, "TASK-10");
    await commitFile(first.path, "work.txt", "partial work\n", "partial work");
    const tip = (await git(first.path, ["rev-parse", "HEAD"])).trim();
    await rm(first.path, { recursive: true, force: true });
    const again = await create(1, "TASK-10");
    expect(again.path).toBe(first.path);
    expect(again.baseSha).toBe(first.baseSha);
    expect((await git(again.path, ["rev-parse", "HEAD"])).trim()).toBe(tip);
  });

  it("refuses a branch checked out in a different worktree", async () => {
    const other = path.join(sandbox, "elsewhere");
    await git(repo, ["worktree", "add", "-b", "factory/TASK-11-r1", other, "main"]);
    await expect(create(1, "TASK-11")).rejects.toThrow(/already checked out in/);
  });
});

describe("diffRun", () => {
  it("returns unified text and per-file stats against the merge base", async () => {
    const wt = await create();
    await commitFile(wt.path, "b.txt", "new\nfile\n", "add b");
    await writeFile(path.join(wt.path, "a.txt"), "one\nTWO\nthree\nfour\n");
    await git(wt.path, ["commit", "-q", "-am", "edit a"]);
    // base moves on; the diff must still be relative to the merge base
    await commitFile(repo, "c.txt", "base only\n", "base change");

    const diff = await diffRun({ mainCheckout: repo, branch: wt.branch, targetBranch: "main" });
    expect(diff.mergeBase).toBe(wt.baseSha);
    expect(diff.unified).toContain("+++ b/b.txt");
    expect(diff.unified).not.toContain("c.txt");
    expect(diff.files).toEqual([
      { path: "a.txt", status: "M", added: 2, deleted: 1 },
      { path: "b.txt", status: "A", added: 2, deleted: 0 },
    ]);
  });

  it("still shows the run's changes after the branch is merged into base, given its fork point", async () => {
    const wt = await create();
    await commitFile(wt.path, "b.txt", "feature\n", "feature");
    await git(repo, ["merge", "-q", "--no-ff", "-m", "merge run", wt.branch]);

    const againstBranch = await diffRun({ mainCheckout: repo, branch: wt.branch, targetBranch: "main" });
    expect(againstBranch.files).toEqual([]);
    const againstForkPoint = await diffRun({ mainCheckout: repo, branch: wt.branch, targetBranch: "main", baseSha: wt.baseSha });
    expect(againstForkPoint.mergeBase).toBe(wt.baseSha);
    expect(againstForkPoint.files).toEqual([{ path: "b.txt", status: "A", added: 1, deleted: 0 }]);
  });

  it("reports deletions and renames", async () => {
    await commitFile(repo, "old.txt", "line 1\nline 2\nline 3\nline 4\n", "old");
    const wt = await create();
    await git(wt.path, ["mv", "old.txt", "new.txt"]);
    await git(wt.path, ["rm", "-q", "a.txt"]);
    await git(wt.path, ["commit", "-q", "-m", "rename and delete"]);
    const diff = await diffRun({ mainCheckout: repo, branch: wt.branch, targetBranch: "main" });
    expect(diff.files).toEqual([
      { path: "a.txt", status: "D", added: 0, deleted: 3 },
      { path: "new.txt", oldPath: "old.txt", status: "R", added: 0, deleted: 0 },
    ]);
  });

  it("lists files in the same order as the file blocks in the unified diff", async () => {
    await commitFile(repo, "old.txt", "line 1\nline 2\nline 3\nline 4\n", "old");
    await commitFile(repo, "zed.txt", "z\n", "zed");
    const wt = await create();
    await git(wt.path, ["mv", "old.txt", "dir-renamed.txt"]);
    await git(wt.path, ["rm", "-q", "zed.txt"]);
    await writeFile(path.join(wt.path, "a.txt"), "one\ntwo\nthree\nfour\n");
    await writeFile(path.join(wt.path, "m.txt"), "added\n");
    await git(wt.path, ["add", "-A"]);
    await git(wt.path, ["commit", "-q", "-m", "mixed"]);
    const diff = await diffRun({ mainCheckout: repo, branch: wt.branch, targetBranch: "main" });
    const headerOrder = [...diff.unified.matchAll(/^diff --git a\/(.+) b\/(.+)$/gm)].map((m) => m[2]!);
    // deleted files keep their path in both header halves
    expect(diff.files.map((f) => f.path)).toEqual(headerOrder);
    expect(diff.files.map((f) => f.status).sort()).toEqual(["A", "D", "M", "R"]);
    expect(diff.files.length).toBe(4);
  });

  it("keeps non-ASCII names unescaped and ignores diff-related user config", async () => {
    const wt = await create();
    await commitFile(wt.path, "caf\u00e9 \u65e5\u672c.txt", "x\n", "non-ascii");
    await git(repo, ["config", "diff.noprefix", "true"]);
    await git(repo, ["config", "diff.mnemonicPrefix", "true"]);
    await git(repo, ["config", "core.quotepath", "true"]);
    await git(repo, ["config", "diff.external", "false"]);
    const diff = await diffRun({ mainCheckout: repo, branch: wt.branch, targetBranch: "main" });
    expect(diff.files.map((f) => f.path)).toEqual(["caf\u00e9 \u65e5\u672c.txt"]);
    expect(diff.unified).toContain("+++ b/caf\u00e9 \u65e5\u672c.txt");
  });

  it("reports the right path when a name contains ' b/'", async () => {
    const wt = await create();
    await mkdir(path.join(wt.path, "x b"), { recursive: true });
    await commitFile(wt.path, "x b/y.txt", "x\n", "tricky");
    const diff = await diffRun({ mainCheckout: repo, branch: wt.branch, targetBranch: "main" });
    expect(diff.files).toEqual([{ path: "x b/y.txt", status: "A", added: 1, deleted: 0 }]);
  });
});

describe("mergeRun", () => {
  it("builds a no-ff merge commit and fast-forwards a clean main on base", async () => {
    const wt = await create();
    await commitFile(wt.path, "b.txt", "feature\n", "feature");
    await commitFile(repo, "c.txt", "base moved\n", "base moves");
    const tipBefore = (await git(repo, ["rev-parse", "main"])).trim();
    await writeFile(path.join(repo, "untracked.txt"), "keep me\n");

    const result = await merge();
    expect(result.status).toBe("merged");
    if (result.status !== "merged") return;
    expect(result.previousBaseSha).toBe(tipBefore);
    expect((await git(repo, ["rev-parse", "main"])).trim()).toBe(result.mergeSha);
    expect((await git(repo, ["rev-list", "--parents", "-n1", "main"])).trim().split(" ")).toHaveLength(3);
    expect((await git(repo, ["log", "-1", "--format=%s", "main"])).trim()).toBe("Merge TASK-1");
    expect(await readFile(path.join(repo, "b.txt"), "utf8")).toBe("feature\n");
    expect(await readFile(path.join(repo, "untracked.txt"), "utf8")).toBe("keep me\n");
    expect((await git(repo, ["symbolic-ref", "--short", "HEAD"])).trim()).toBe("main");
    expect(await git(repo, ["worktree", "list", "--porcelain"])).not.toContain("merge-");
    expect(await git(repo, ["for-each-ref", "refs/factory"])).toBe("");
  });

  it("waits and keeps the merge commit on a factory ref when main is on another branch", async () => {
    const wt = await create();
    await commitFile(wt.path, "b.txt", "feature\n", "feature");
    await git(repo, ["checkout", "-q", "-b", "other"]);
    const mainTip = (await git(repo, ["rev-parse", "main"])).trim();

    const result = await merge();
    expect(result).toMatchObject({ status: "waiting", reason: "main-not-on-base", currentBranch: "other" });
    if (result.status !== "waiting") return;
    expect((await git(repo, ["rev-parse", "main"])).trim()).toBe(mainTip);
    expect((await git(repo, ["rev-parse", result.ref])).trim()).toBe(result.mergeSha);
    expect(await exists(path.join(repo, "b.txt"))).toBe(false);
    expect((await git(repo, ["symbolic-ref", "--short", "HEAD"])).trim()).toBe("other");
    expect(await getMainCheckoutStatus({ mainCheckout: repo, baseBranch: "main" })).toEqual({
      currentBranch: "other",
      onBase: false,
      dirty: false,
    });
  });

  it("merges when main has local edits to files the merge does not touch, and keeps them", async () => {
    const wt = await create();
    await commitFile(wt.path, "b.txt", "feature\n", "feature");
    await writeFile(path.join(repo, "a.txt"), "dirty\n");
    await git(repo, ["add", "a.txt"]);
    await writeFile(path.join(repo, "a.txt"), "dirty again\n");
    await writeFile(path.join(repo, "untracked.txt"), "keep me\n");

    const result = await merge();
    expect(result.status).toBe("merged");
    expect(await readFile(path.join(repo, "b.txt"), "utf8")).toBe("feature\n");
    expect(await readFile(path.join(repo, "a.txt"), "utf8")).toBe("dirty again\n");
    expect(await git(repo, ["status", "--porcelain"])).toContain("a.txt");
  });

  it("waits with git's message when main has local edits to a file the merge changes", async () => {
    const wt = await create();
    await commitFile(wt.path, "a.txt", "one\ntwo\nthree\nfour\n", "branch edit");
    await writeFile(path.join(repo, "a.txt"), "dirty\n");
    const mainTip = (await git(repo, ["rev-parse", "main"])).trim();

    const result = await merge();
    expect(result).toMatchObject({ status: "waiting", reason: "local-changes" });
    if (result.status !== "waiting") return;
    expect(result.detail).toContain("a.txt");
    expect((await git(repo, ["rev-parse", "main"])).trim()).toBe(mainTip);
    expect((await git(repo, ["rev-parse", result.ref])).trim()).toBe(result.mergeSha);
    expect(await readFile(path.join(repo, "a.txt"), "utf8")).toBe("dirty\n");
  });

  it("waits when an untracked file would be overwritten", async () => {
    const wt = await create();
    await commitFile(wt.path, "b.txt", "feature\n", "feature");
    await writeFile(path.join(repo, "b.txt"), "mine\n");
    const mainTip = (await git(repo, ["rev-parse", "main"])).trim();

    const result = await merge();
    expect(result).toMatchObject({ status: "waiting", reason: "local-changes" });
    expect((await git(repo, ["rev-parse", "main"])).trim()).toBe(mainTip);
    expect(await readFile(path.join(repo, "b.txt"), "utf8")).toBe("mine\n");
  });

  it("removes a stale pending-merge ref when it merges again", async () => {
    const wt = await create();
    await commitFile(wt.path, "b.txt", "feature\n", "feature");
    await writeFile(path.join(repo, "b.txt"), "mine\n");
    expect((await merge()).status).toBe("waiting");
    await rm(path.join(repo, "b.txt"));
    expect((await merge()).status).toBe("merged");
    expect(await git(repo, ["for-each-ref", "refs/factory"])).toBe("");
  });

  it("reports up-to-date for a branch already merged", async () => {
    const wt = await create();
    await commitFile(wt.path, "b.txt", "feature\n", "feature");
    expect((await merge()).status).toBe("merged");
    expect(await merge()).toEqual({ status: "up-to-date" });
  });

  describe("merge-time check", () => {
    const mergeChecked = (checkMerged: NonNullable<Parameters<typeof mergeRun>[0]["checkMerged"]>, mutex?: KeyedMutex) =>
      mergeRun({ mainCheckout: repo, factoryHome, branch: "factory/TASK-1-r1", baseBranch: "main", targetBranch: "main", message: "Merge TASK-1", checkMerged, mutex });

    it("does not run the check when base has not moved", async () => {
      const wt = await create();
      await commitFile(wt.path, "b.txt", "feature\n", "feature");
      let ran = 0;
      const result = await mergeChecked(async () => {
        ran++;
        return { passed: true };
      });
      expect(ran).toBe(0);
      expect(result).toMatchObject({ status: "merged", checked: false });
    });

    it("runs the check on the merged tree when base moved and advances base when it passes", async () => {
      const wt = await create();
      await commitFile(wt.path, "b.txt", "feature\n", "feature");
      await commitFile(repo, "c.txt", "base moved\n", "base moves");
      const seen: string[] = [];
      const result = await mergeChecked(async ({ worktreePath, mergeSha }) => {
        seen.push((await git(worktreePath, ["rev-parse", "HEAD"])).trim());
        expect(await exists(path.join(worktreePath, "b.txt"))).toBe(true);
        expect(await exists(path.join(worktreePath, "c.txt"))).toBe(true);
        expect(await exists(path.join(repo, "b.txt"))).toBe(false);
        expect(seen[0]).toBe(mergeSha);
        return { passed: true };
      });
      expect(result).toMatchObject({ status: "merged", checked: true });
      if (result.status !== "merged") return;
      expect(seen).toEqual([result.mergeSha]);
      expect((await git(repo, ["rev-parse", "main"])).trim()).toBe(result.mergeSha);
      expect(await git(repo, ["worktree", "list", "--porcelain"])).not.toContain("merge-");
    });

    it("leaves base unchanged and cleans up when the check fails", async () => {
      const wt = await create();
      await commitFile(wt.path, "b.txt", "feature\n", "feature");
      await commitFile(repo, "c.txt", "base moved\n", "base moves");
      const mainTip = (await git(repo, ["rev-parse", "main"])).trim();
      const result = await mergeChecked(async () => ({ passed: false, detail: "3 tests failed" }));
      expect(result).toMatchObject({ status: "checks-failed", detail: "3 tests failed" });
      expect((await git(repo, ["rev-parse", "main"])).trim()).toBe(mainTip);
      expect(await exists(path.join(repo, "b.txt"))).toBe(false);
      expect(await git(repo, ["worktree", "list", "--porcelain"])).not.toContain("merge-");
    });

    it("releases the main-checkout mutex while the check runs", async () => {
      const wt = await create();
      await commitFile(wt.path, "b.txt", "feature\n", "feature");
      await commitFile(repo, "c.txt", "base moved\n", "base moves");
      const mutex = new KeyedMutex();
      let acquiredDuringCheck = false;
      await mergeChecked(async () => {
        await mutex.run(repo, async () => {
          acquiredDuringCheck = true;
        });
        return { passed: true };
      }, mutex);
      expect(acquiredDuringCheck).toBe(true);
    });

    it("rebuilds and checks again when base moves while the check runs", async () => {
      const wt = await create();
      await commitFile(wt.path, "b.txt", "feature\n", "feature");
      await commitFile(repo, "c.txt", "base moved\n", "base moves");
      const merged: string[] = [];
      const result = await mergeChecked(async ({ mergeSha }) => {
        merged.push(mergeSha);
        if (merged.length === 1) await commitFile(repo, "d.txt", "moved again\n", "base moves again");
        return { passed: true };
      });
      expect(merged).toHaveLength(2);
      expect(result).toMatchObject({ status: "merged", checked: true, mergeSha: merged[1] });
      expect(await exists(path.join(repo, "d.txt"))).toBe(true);
      expect(await exists(path.join(repo, "b.txt"))).toBe(true);
    });

    it("refuses without running the check when main is off base", async () => {
      const wt = await create();
      await commitFile(wt.path, "b.txt", "feature\n", "feature");
      await commitFile(repo, "c.txt", "base moved\n", "base moves");
      await git(repo, ["checkout", "-q", "-b", "other"]);
      let ran = 0;
      const result = await mergeChecked(async () => {
        ran++;
        return { passed: true };
      });
      expect(result).toMatchObject({ status: "waiting", reason: "main-not-on-base" });
      expect(ran).toBe(0);
    });
  });

  it("aborts a conflicting merge, cleans up and leaves main untouched", async () => {
    const wt = await create();
    await commitFile(wt.path, "a.txt", "one\nBRANCH\nthree\n", "branch edit");
    await commitFile(repo, "a.txt", "one\nBASE\nthree\n", "base edit");
    const mainTip = (await git(repo, ["rev-parse", "main"])).trim();

    const result = await merge();
    expect(result).toEqual({ status: "conflict", files: ["a.txt"] });
    expect((await git(repo, ["rev-parse", "main"])).trim()).toBe(mainTip);
    expect(await git(repo, ["status", "--porcelain"])).toBe("");
    expect(await git(repo, ["worktree", "list", "--porcelain"])).not.toContain("merge-");
    expect(await git(repo, ["for-each-ref", "refs/factory"])).toBe("");
  });
});

describe("removeRunWorktree", () => {
  it("removes the worktree and the branch", async () => {
    const wt = await create();
    await writeFile(path.join(wt.path, "scratch.txt"), "untracked\n");
    await removeRunWorktree({ mainCheckout: repo, worktreePath: wt.path, branch: wt.branch });
    expect(await exists(wt.path)).toBe(false);
    expect(await branches()).toEqual(["main"]);
    expect(await git(repo, ["worktree", "list", "--porcelain"])).not.toContain(wt.path);
  });
});

describe("pruneRunWorktrees", () => {
  it("removes only aborted or blocked runs older than the max age", async () => {
    const now = new Date("2026-12-01T00:00:00Z");
    const day = 24 * 60 * 60 * 1000;
    const runs = [];
    const specs: Array<[number, string, number | null]> = [
      [1, "aborted", 10],
      [2, "blocked", 10],
      [3, "aborted", 1],
      [4, "merged", 10],
      [5, "running", 10],
      [6, "aborted", null],
    ];
    for (const [n, state, ageDays] of specs) {
      const wt = await create(n);
      runs.push({
        worktreePath: wt.path,
        branch: wt.branch,
        state,
        endedAt: ageDays === null ? null : new Date(now.getTime() - ageDays * day),
      });
    }
    const removed = await pruneRunWorktrees({ mainCheckout: repo, runs, maxAgeMs: 7 * day, now });
    expect(removed.map((r) => r.branch)).toEqual(["factory/TASK-1-r1", "factory/TASK-1-r2"]);
    expect(await exists(runs[0]!.worktreePath)).toBe(false);
    expect(await exists(runs[2]!.worktreePath)).toBe(true);
    expect((await branches()).sort()).toEqual(
      ["factory/TASK-1-r3", "factory/TASK-1-r4", "factory/TASK-1-r5", "factory/TASK-1-r6", "main"].sort(),
    );
  });
});

describe("mutex", () => {
  it("serializes concurrent operations on one checkout", async () => {
    const events: string[] = [];
    let active = 0;
    let maxActive = 0;
    class RecordingMutex extends KeyedMutex {
      override run<T>(key: string, fn: () => Promise<T>): Promise<T> {
        return super.run(key, async () => {
          active++;
          maxActive = Math.max(maxActive, active);
          events.push(`start:${key}`);
          try {
            return await fn();
          } finally {
            active--;
          }
        });
      }
    }
    const mutex = new RecordingMutex();
    const wt = await createRunWorktree({
      mainCheckout: repo, factoryHome, projectSlug: "proj", taskId: "TASK-1", runNumber: 1, baseBranch: "main", mutex,
    });
    await commitFile(wt.path, "b.txt", "feature\n", "feature");
    const others = [2, 3, 4].map((n) =>
      createRunWorktree({
        mainCheckout: repo, factoryHome, projectSlug: "proj", taskId: "TASK-1", runNumber: n, baseBranch: "main", mutex,
      }),
    );
    const merged = mergeRun({
      mainCheckout: repo, factoryHome, branch: wt.branch, baseBranch: "main", targetBranch: "main", message: "m", mutex,
    });
    const status = getMainCheckoutStatus({ mainCheckout: repo, baseBranch: "main", mutex });
    await Promise.all([...others, merged, status]);
    expect(maxActive).toBe(1);
    expect(events).toHaveLength(1 + 3 + 1 + 1);
    expect(new Set(events)).toEqual(new Set([`start:${repo}`]));
  });
});

/** Installs a post-merge hook that commits to main in the main checkout, as another process would while a merge is built. */
async function moveBaseOnEveryMerge(onlyOnce: boolean): Promise<void> {
  const marker = path.join(sandbox, "hook-ran");
  const script = [
    "#!/bin/sh",
    onlyOnce ? `[ -e "${marker}" ] && exit 0` : "",
    `touch "${marker}"`,
    "unset GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE",
    `cd "${repo}"`,
    `echo "$(date +%s%N)" >> moved.txt`,
    "git add moved.txt",
    'git commit -q -m "moved while building"',
  ].join("\n");
  const hook = path.join(repo, ".git", "hooks", "post-merge");
  await writeFile(hook, `${script}\n`);
  await chmod(hook, 0o755);
}

describe("mergeRun when base moves between build and advance", () => {
  it("rebuilds on the new base tip when no check runs", async () => {
    const wt = await create();
    await commitFile(wt.path, "b.txt", "feature\n", "feature");
    await moveBaseOnEveryMerge(true);
    const result = await merge();
    expect(result.status).toBe("merged");
    if (result.status !== "merged") return;
    expect((await git(repo, ["rev-parse", "main"])).trim()).toBe(result.mergeSha);
    expect(await readFile(path.join(repo, "moved.txt"), "utf8")).not.toBe("");
    expect(await readFile(path.join(repo, "b.txt"), "utf8")).toBe("feature\n");
    expect(await git(repo, ["worktree", "list", "--porcelain"])).not.toContain("merge-");
  });

  it("gives up after MAX_MERGE_BUILDS builds and leaves no temporary worktree", async () => {
    const wt = await create();
    await commitFile(wt.path, "b.txt", "feature\n", "feature");
    await moveBaseOnEveryMerge(false);
    await expect(merge()).rejects.toThrow(`rebuilt ${MAX_MERGE_BUILDS} times`);
    expect(await git(repo, ["worktree", "list", "--porcelain"])).not.toContain("merge-");
  });
});

describe("listUncommittedChanges", () => {
  it("lists staged and unstaged tracked changes and ignores untracked files", async () => {
    const wt = await create();
    await commitFile(wt.path, "b.txt", "one\n", "add b");
    await writeFile(path.join(wt.path, "a.txt"), "changed\n");
    await writeFile(path.join(wt.path, "b.txt"), "changed\n");
    await git(wt.path, ["add", "b.txt"]);
    await writeFile(path.join(wt.path, "untracked.txt"), "x\n");
    expect((await listUncommittedChanges(wt.path)).sort()).toEqual(["a.txt", "b.txt"]);
  });

  it("is empty for a clean worktree", async () => {
    const wt = await create();
    expect(await listUncommittedChanges(wt.path)).toEqual([]);
  });
});

describe("removeStaleMergeWorktrees", () => {
  it("removes registered merge worktrees under the factory home and their folders", async () => {
    const tempRoot = path.join(factoryHome, "tmp", "merge-abc");
    await mkdir(tempRoot, { recursive: true });
    const tempPath = path.join(await realpath(tempRoot), "wt");
    await git(repo, ["worktree", "add", "--detach", tempPath, "main"]);
    const other = path.join(sandbox, "other-wt");
    await git(repo, ["worktree", "add", "--detach", other, "main"]);

    const removed = await removeStaleMergeWorktrees({ mainCheckout: repo, factoryHome });
    expect(removed).toEqual([tempPath]);
    expect(await exists(tempRoot)).toBe(false);
    const listing = await git(repo, ["worktree", "list", "--porcelain"]);
    expect(listing).not.toContain("merge-abc");
    expect(listing).toContain(other);
  });

  it("does nothing when there is no merge temp folder", async () => {
    expect(await removeStaleMergeWorktrees({ mainCheckout: repo, factoryHome })).toEqual([]);
  });
});
