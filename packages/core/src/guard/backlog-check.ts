import { git, gitRaw } from "../git/exec.js";

export const REVERT_COMMIT_MESSAGE = "factory: revert agent changes under the backlog folder";
const REVERT_AUTHOR_NAME = "factory";
const REVERT_AUTHOR_EMAIL = "factory@localhost";

export interface BacklogCheckInput {
  /** The run's worktree. */
  worktreePath: string;
  /** Commit (or ref) the run branch started from; use the fork point, not a base tip that has moved. */
  baseRef: string;
  /** The project's backlog folder, relative to the worktree root (e.g. "backlog"). */
  backlogDir: string;
}

export type BacklogCheckResult =
  | { clean: true }
  | {
      clean: false;
      /** Every path under the backlog folder that differed from base (changed, added, deleted or untracked), repo-relative. */
      paths: string[];
      /** True when, after the revert, nothing under the backlog folder differs from base any more. */
      reverted: boolean;
      /** True when the agent had committed changes there and a revert commit was added to the branch. */
      revertCommitCreated: boolean;
    };

function splitZ(out: string): string[] {
  return out.split("\0").filter((p) => p.length > 0);
}

/** Paths under backlogDir that differ from baseRef in HEAD, the index or the working tree, plus untracked files. */
async function changedPaths(worktreePath: string, baseRef: string, backlogDir: string): Promise<string[]> {
  const tracked = splitZ(await git(worktreePath, ["diff", "--name-only", "-z", baseRef, "--", backlogDir]));
  const untracked = splitZ(await git(worktreePath, ["ls-files", "--others", "--exclude-standard", "-z", "--", backlogDir]));
  return [...new Set([...tracked, ...untracked])].sort();
}

/**
 * After an agent step: the run branch must carry no change under the backlog folder.
 * Otherwise the folder is restored to baseRef in the index and working tree (files the
 * agent added are removed, deleted ones come back), untracked files there are removed,
 * and, if HEAD itself differed from base there, a revert commit is made so the branch
 * carries no task-file changes. Git-ignored files are left alone.
 */
export async function checkBacklogUntouched(input: BacklogCheckInput): Promise<BacklogCheckResult> {
  const { worktreePath, baseRef, backlogDir } = input;
  const paths = await changedPaths(worktreePath, baseRef, backlogDir);
  if (paths.length === 0) return { clean: true };

  const headDiffers = (await gitRaw(worktreePath, ["diff", "--quiet", baseRef, "HEAD", "--", backlogDir])).code !== 0;

  const addedByAgent = splitZ(await git(worktreePath, ["diff", "--name-only", "--diff-filter=A", "-z", baseRef, "--", backlogDir]));
  if (addedByAgent.length > 0) await git(worktreePath, ["rm", "-f", "-q", "--", ...addedByAgent]);

  const baseHasFiles = (await git(worktreePath, ["ls-tree", "-r", "--name-only", baseRef, "--", backlogDir])).trim() !== "";
  if (baseHasFiles) {
    await git(worktreePath, ["restore", `--source=${baseRef}`, "--staged", "--worktree", "--", backlogDir]);
  }
  await git(worktreePath, ["clean", "-f", "-d", "-q", "--", backlogDir]);

  let revertCommitCreated = false;
  if (headDiffers) {
    await git(worktreePath, [
      "-c", `user.name=${REVERT_AUTHOR_NAME}`,
      "-c", `user.email=${REVERT_AUTHOR_EMAIL}`,
      "commit", "--no-verify", "-q", "-m", REVERT_COMMIT_MESSAGE,
    ]);
    revertCommitCreated = true;
  }

  const remaining = await changedPaths(worktreePath, baseRef, backlogDir);
  return { clean: false, paths, reverted: remaining.length === 0, revertCommitCreated };
}
