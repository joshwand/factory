import { mkdir, mkdtemp, realpath, rm } from "node:fs/promises";
import path from "node:path";
import { mainCheckoutMutex, type KeyedMutex } from "../util/keyed-mutex.js";
import { checkoutKey, git, gitRaw } from "./exec.js";

export const RUN_BRANCH_PREFIX = "factory/";
export const WORKTREES_DIR = "worktrees";
export const MERGE_TEMP_DIR = "tmp";
/** Merge commits that could not be fast-forwarded into main are kept reachable under this ref namespace. */
export const PENDING_MERGE_REF_PREFIX = "refs/factory/pending-merge/";
export const PRUNABLE_STATES: readonly string[] = ["aborted", "blocked"];

export interface MutexOption {
  /** Defaults to the shared mainCheckoutMutex. */
  mutex?: KeyedMutex;
}

async function withMainCheckout<T>(
  mainCheckout: string,
  mutex: KeyedMutex | undefined,
  fn: () => Promise<T>,
): Promise<T> {
  const key = await checkoutKey(mainCheckout);
  return (mutex ?? mainCheckoutMutex).run(key, fn);
}

export function runBranchName(taskId: string, runNumber: number): string {
  return `${RUN_BRANCH_PREFIX}${taskId}-r${runNumber}`;
}

export function runWorktreePath(factoryHome: string, projectSlug: string, taskId: string, runNumber: number): string {
  return path.join(factoryHome, WORKTREES_DIR, projectSlug, `${taskId}-r${runNumber}`);
}

// ---- create ----

export interface CreateRunWorktreeOptions extends MutexOption {
  mainCheckout: string;
  factoryHome: string;
  projectSlug: string;
  taskId: string;
  runNumber: number;
  baseBranch: string;
}

export interface RunWorktree {
  path: string;
  branch: string;
  baseSha: string;
}

/** Creates branch factory/<task>-r<n> from the base branch tip as a linked worktree. */
export function createRunWorktree(options: CreateRunWorktreeOptions): Promise<RunWorktree> {
  const { mainCheckout, factoryHome, projectSlug, taskId, runNumber, baseBranch } = options;
  return withMainCheckout(mainCheckout, options.mutex, async () => {
    const branch = runBranchName(taskId, runNumber);
    const worktreePath = runWorktreePath(factoryHome, projectSlug, taskId, runNumber);
    await mkdir(path.dirname(worktreePath), { recursive: true });
    const baseSha = (await git(mainCheckout, ["rev-parse", "--verify", `refs/heads/${baseBranch}^{commit}`])).trim();
    await git(mainCheckout, ["worktree", "add", "-b", branch, worktreePath, baseSha]);
    return { path: worktreePath, branch, baseSha };
  });
}

// ---- diff ----

export type FileStatus = "A" | "M" | "D" | "R";

export interface FileDiffStat {
  path: string;
  /** Set for renames. */
  oldPath?: string;
  status: FileStatus;
  added: number;
  deleted: number;
}

export interface RunDiff {
  mergeBase: string;
  unified: string;
  files: FileDiffStat[];
}

export interface DiffRunOptions extends MutexOption {
  mainCheckout: string;
  branch: string;
  baseBranch: string;
  /**
   * The run's fork point. When set, the diff starts from the merge base of this commit
   * and the branch, so a run already merged into base still shows its own changes.
   */
  baseSha?: string;
}

function toStatus(letter: string): FileStatus {
  switch (letter) {
    case "A":
      return "A";
    case "D":
      return "D";
    case "R":
      return "R";
    default:
      return "M";
  }
}

/** Parses `git diff --name-status -z`, keyed by the new path. */
function parseNameStatus(raw: string): Map<string, { status: FileStatus; oldPath?: string }> {
  const fields = raw.split("\0");
  const out = new Map<string, { status: FileStatus; oldPath?: string }>();
  let i = 0;
  while (i < fields.length && fields[i] !== "") {
    const code = fields[i++]!;
    const status = toStatus(code[0]!);
    if (code[0] === "R" || code[0] === "C") {
      const oldPath = fields[i++]!;
      const newPath = fields[i++]!;
      out.set(newPath, { status, oldPath });
    } else {
      out.set(fields[i++]!, { status });
    }
  }
  return out;
}

/** Parses `git diff --numstat -z` into added/deleted keyed by the new path. */
function parseNumstat(raw: string): Map<string, { added: number; deleted: number }> {
  const fields = raw.split("\0");
  const out = new Map<string, { added: number; deleted: number }>();
  let i = 0;
  while (i < fields.length && fields[i] !== "") {
    const [add, del, pathPart] = fields[i++]!.split("\t");
    let filePath = pathPart!;
    if (filePath === "") {
      i++; // old path of a rename
      filePath = fields[i++]!;
    }
    out.set(filePath, { added: add === "-" ? 0 : Number(add), deleted: del === "-" ? 0 : Number(del) });
  }
  return out;
}

/** Keeps non-ASCII paths unescaped in diff headers regardless of the user's git config. */
const DIFF_CONFIG_ARGS = ["-c", "core.quotepath=false"];
/** Fixed header prefixes, so `diff.noprefix` and `diff.mnemonicPrefix` cannot change them. */
const DIFF_PREFIX_ARGS = ["--src-prefix=a/", "--dst-prefix=b/"];

/** Diff of a run branch against its merge base with the run's fork point, or else the base branch. */
export function diffRun(options: DiffRunOptions): Promise<RunDiff> {
  const { mainCheckout, branch, baseBranch, baseSha } = options;
  return withMainCheckout(mainCheckout, options.mutex, async () => {
    const base = baseSha ?? `refs/heads/${baseBranch}`;
    const head = `refs/heads/${branch}`;
    const mergeBase = (await git(mainCheckout, ["merge-base", base, head])).trim();
    const range = [mergeBase, head];
    const diffGit = (...args: string[]): Promise<string> =>
      git(mainCheckout, [...DIFF_CONFIG_ARGS, "diff", "--no-ext-diff", ...args, "-M", ...range]);
    const unified = await diffGit("--no-color", ...DIFF_PREFIX_ARGS);
    const nameStatus = parseNameStatus(await diffGit("--name-status", "-z"));
    const numstat = parseNumstat(await diffGit("--numstat", "-z"));
    const files: FileDiffStat[] = [...nameStatus].map(([filePath, info]) => {
      const counts = numstat.get(filePath) ?? { added: 0, deleted: 0 };
      return { path: filePath, ...(info.oldPath ? { oldPath: info.oldPath } : {}), status: info.status, ...counts };
    });
    return { mergeBase, unified, files };
  });
}

// ---- main checkout status ----

export interface MainCheckoutStatus {
  /** Current branch of the main checkout, or null when HEAD is detached. */
  currentBranch: string | null;
  onBase: boolean;
  /** Staged or unstaged changes to tracked files. Untracked files do not count. */
  dirty: boolean;
}

async function readMainCheckoutStatus(mainCheckout: string, baseBranch: string): Promise<MainCheckoutStatus> {
  const head = await gitRaw(mainCheckout, ["symbolic-ref", "--short", "-q", "HEAD"]);
  const currentBranch = head.code === 0 ? head.stdout.trim() : null;
  const porcelain = await git(mainCheckout, ["status", "--porcelain", "--untracked-files=no"]);
  return { currentBranch, onBase: currentBranch === baseBranch, dirty: porcelain.trim() !== "" };
}

/** Reports whether the main checkout is on its base branch (drives the project warning). */
export function getMainCheckoutStatus(
  options: MutexOption & { mainCheckout: string; baseBranch: string },
): Promise<MainCheckoutStatus> {
  return withMainCheckout(options.mainCheckout, options.mutex, () =>
    readMainCheckoutStatus(options.mainCheckout, options.baseBranch),
  );
}

// ---- merge ----

export type WaitingReason = "main-not-on-base" | "main-dirty" | "untracked-overwrite";

export type MergeResult =
  | { status: "merged"; mergeSha: string; previousBaseSha: string }
  | { status: "up-to-date" }
  | {
      status: "waiting";
      reason: WaitingReason;
      mergeSha: string;
      /** Ref keeping the otherwise unreferenced merge commit alive while it waits. */
      ref: string;
      currentBranch: string | null;
      detail?: string;
    }
  | { status: "conflict"; files: string[] };

export interface MergeRunOptions extends MutexOption {
  mainCheckout: string;
  factoryHome: string;
  branch: string;
  baseBranch: string;
  message: string;
}

async function removeTempWorktree(mainCheckout: string, tempPath: string, tempRoot: string): Promise<void> {
  await gitRaw(mainCheckout, ["worktree", "remove", "--force", tempPath]);
  await rm(tempRoot, { recursive: true, force: true });
  await gitRaw(mainCheckout, ["worktree", "prune"]);
}

/**
 * Merges a run branch into base with a merge commit built in a temporary detached worktree
 * of the base tip, then fast-forwards the main checkout when it is on base and clean.
 * The main checkout's branch and working tree are untouched except by that fast-forward.
 */
export function mergeRun(options: MergeRunOptions): Promise<MergeResult> {
  const { mainCheckout, factoryHome, branch, baseBranch, message } = options;
  return withMainCheckout(mainCheckout, options.mutex, async () => {
    const baseTip = (await git(mainCheckout, ["rev-parse", "--verify", `refs/heads/${baseBranch}^{commit}`])).trim();
    const tempParent = path.join(factoryHome, MERGE_TEMP_DIR);
    await mkdir(tempParent, { recursive: true });
    const tempRoot = await realpath(await mkdtemp(path.join(tempParent, "merge-")));
    const tempPath = path.join(tempRoot, "wt");
    let mergeSha: string;
    try {
      await git(mainCheckout, ["worktree", "add", "--detach", tempPath, baseTip]);
      const merged = await gitRaw(tempPath, ["merge", "--no-ff", "-m", message, `refs/heads/${branch}`]);
      if (merged.code !== 0) {
        const unmerged = await gitRaw(tempPath, ["diff", "--name-only", "--diff-filter=U"]);
        const files = unmerged.stdout.split("\n").filter((line) => line !== "");
        await gitRaw(tempPath, ["merge", "--abort"]);
        if (files.length === 0) throw new Error(`git merge failed: ${merged.stderr.trim() || merged.stdout.trim()}`);
        return { status: "conflict", files };
      }
      mergeSha = (await git(tempPath, ["rev-parse", "HEAD"])).trim();
    } finally {
      await removeTempWorktree(mainCheckout, tempPath, tempRoot);
    }
    if (mergeSha === baseTip) return { status: "up-to-date" };

    const status = await readMainCheckoutStatus(mainCheckout, baseBranch);
    const ref = `${PENDING_MERGE_REF_PREFIX}${branch}`;
    const waiting = async (reason: WaitingReason, detail?: string): Promise<MergeResult> => {
      await git(mainCheckout, ["update-ref", ref, mergeSha]);
      return {
        status: "waiting",
        reason,
        mergeSha,
        ref,
        currentBranch: status.currentBranch,
        ...(detail ? { detail } : {}),
      };
    };
    if (!status.onBase) return waiting("main-not-on-base");
    if (status.dirty) return waiting("main-dirty");
    const advanced = await gitRaw(mainCheckout, ["merge", "--ff-only", mergeSha]);
    if (advanced.code !== 0) return waiting("untracked-overwrite", advanced.stderr.trim());
    await gitRaw(mainCheckout, ["update-ref", "-d", ref]);
    return { status: "merged", mergeSha, previousBaseSha: baseTip };
  });
}

// ---- remove and prune ----

export interface RemoveRunWorktreeOptions extends MutexOption {
  mainCheckout: string;
  worktreePath: string;
  branch: string;
}

async function removeRunWorktreeLocked(mainCheckout: string, worktreePath: string, branch: string): Promise<void> {
  await gitRaw(mainCheckout, ["worktree", "remove", "--force", worktreePath]);
  await rm(worktreePath, { recursive: true, force: true });
  await gitRaw(mainCheckout, ["worktree", "prune"]);
  await gitRaw(mainCheckout, ["branch", "-D", branch]);
}

/** Removes a run's linked worktree and deletes its branch. Missing pieces are ignored. */
export function removeRunWorktree(options: RemoveRunWorktreeOptions): Promise<void> {
  const { mainCheckout, worktreePath, branch } = options;
  return withMainCheckout(mainCheckout, options.mutex, () =>
    removeRunWorktreeLocked(mainCheckout, worktreePath, branch),
  );
}

export interface PrunableRun {
  worktreePath: string;
  branch: string;
  state: string;
  endedAt: Date | null;
}

export interface PruneOptions extends MutexOption {
  mainCheckout: string;
  runs: PrunableRun[];
  maxAgeMs: number;
  now?: Date;
}

/** Removes worktrees and branches of aborted or blocked runs that ended more than maxAgeMs ago. */
export function pruneRunWorktrees(options: PruneOptions): Promise<PrunableRun[]> {
  const { mainCheckout, runs, maxAgeMs } = options;
  const nowMs = (options.now ?? new Date()).getTime();
  return withMainCheckout(mainCheckout, options.mutex, async () => {
    const removed: PrunableRun[] = [];
    for (const run of runs) {
      if (!PRUNABLE_STATES.includes(run.state) || run.endedAt === null) continue;
      if (nowMs - run.endedAt.getTime() <= maxAgeMs) continue;
      await removeRunWorktreeLocked(mainCheckout, run.worktreePath, run.branch);
      removed.push(run);
    }
    return removed;
  });
}
