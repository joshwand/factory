import { git, gitRaw } from "./exec.js";

/** What merging the base branch into a run branch did. */
export type SyncMergeResult =
  | { status: "unchanged"; baseTip: string }
  | { status: "merged"; baseTip: string; mergeSha: string }
  | { status: "conflict"; baseTip: string; files: string[] };

export interface SyncMergeOptions {
  worktreePath: string;
  /** The branch to merge in: the base branch or the run's feature branch. */
  targetBranch: string;
  /** Subject of the merge commit. */
  message: string;
}

const lines = (text: string): string[] => text.split("\n").filter((line) => line !== "");

/** The commit a branch name points to, read from the worktree's repository. */
export async function resolveBranchTip(worktreePath: string, branch: string): Promise<string> {
  return (await git(worktreePath, ["rev-parse", "--verify", `refs/heads/${branch}^{commit}`])).trim();
}

/** Whether `commit` is HEAD or one of its ancestors in the worktree. */
export async function isAncestorOfHead(worktreePath: string, commit: string): Promise<boolean> {
  return (await gitRaw(worktreePath, ["merge-base", "--is-ancestor", commit, "HEAD"])).code === 0;
}

/** Whether `ancestor` is `descendant` or one of its ancestors. */
export async function isAncestor(worktreePath: string, ancestor: string, descendant: string): Promise<boolean> {
  return (await gitRaw(worktreePath, ["merge-base", "--is-ancestor", ancestor, descendant])).code === 0;
}

/** Paths with unresolved merge conflicts (unmerged index entries) in the worktree. */
export async function unmergedPaths(worktreePath: string): Promise<string[]> {
  return lines((await git(worktreePath, ["diff", "--name-only", "--diff-filter=U"])));
}

/** Whether a merge is in progress in the worktree (it stopped on conflicts and was neither committed nor aborted). */
export async function mergeInProgress(worktreePath: string): Promise<boolean> {
  return (await gitRaw(worktreePath, ["rev-parse", "-q", "--verify", "MERGE_HEAD"])).code === 0;
}

/** The commit being merged in a worktree whose merge is in progress. */
export async function mergeHeadSha(worktreePath: string): Promise<string> {
  return (await git(worktreePath, ["rev-parse", "--verify", "MERGE_HEAD"])).trim();
}

/**
 * Files among `files` that still contain conflict markers (a line starting with seven `<` or `>` and a space or the end of line).
 * Files that no longer exist are skipped.
 */
export async function filesWithConflictMarkers(worktreePath: string, files: readonly string[], pattern: string): Promise<string[]> {
  if (files.length === 0) return [];
  const result = await gitRaw(worktreePath, ["grep", "-I", "-l", "-E", "-e", pattern, "--", ...files]);
  if (result.code !== 0 && result.code !== 1) return [];
  return lines(result.stdout);
}

/**
 * Merges the current tip of the target branch into the worktree's branch with a merge commit (no
 * fast-forward, no rebase). Does nothing when the tip is already in the branch. A conflict leaves the
 * merge in progress with its markers in the worktree and lists the unmerged files; a merge that fails
 * for another reason (for example local edits it would overwrite) throws.
 */
export async function mergeBaseIntoBranch(options: SyncMergeOptions): Promise<SyncMergeResult> {
  const { worktreePath, targetBranch, message } = options;
  const baseTip = await resolveBranchTip(worktreePath, targetBranch);
  if (await isAncestorOfHead(worktreePath, baseTip)) return { status: "unchanged", baseTip };
  const merged = await gitRaw(worktreePath, ["merge", "--no-ff", "-m", message, baseTip]);
  if (merged.code === 0) {
    return { status: "merged", baseTip, mergeSha: (await git(worktreePath, ["rev-parse", "HEAD"])).trim() };
  }
  const files = await unmergedPaths(worktreePath);
  if (files.length === 0) throw new Error(`git merge of ${targetBranch} failed: ${merged.stderr.trim() || merged.stdout.trim()}`);
  return { status: "conflict", baseTip, files };
}
