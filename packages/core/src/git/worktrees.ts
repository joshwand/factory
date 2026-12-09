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
  /** The branch the run starts from and later merges into; defaults to the base branch. */
  targetBranch?: string;
  /**
   * Branch the run branch starts from instead of the target tip (a parent's feature branch, for its own run).
   * Used when it exists; otherwise the run starts from the target tip. `baseSha` stays the target tip.
   */
  startBranch?: string;
}

export interface RunWorktree {
  path: string;
  branch: string;
  baseSha: string;
}

/**
 * Creates branch factory/<task>-r<n> from the target branch tip as a linked worktree. A target other
 * than the base branch (a feature branch) is created from the base tip first when it does not exist,
 * and used as it is when it does. When the run's branch already exists (an earlier attempt of the
 * worktree step created it and stopped before recording it), the branch is reused: its worktree is
 * kept when it is already linked at the run's path, and linked there when it is not. The base sha is
 * then the merge base of the branch and the target tip.
 */
export function createRunWorktree(options: CreateRunWorktreeOptions): Promise<RunWorktree> {
  const { mainCheckout, factoryHome, projectSlug, taskId, runNumber, baseBranch } = options;
  return withMainCheckout(mainCheckout, options.mutex, async () => {
    const branch = runBranchName(taskId, runNumber);
    const worktreePath = runWorktreePath(factoryHome, projectSlug, taskId, runNumber);
    await mkdir(path.dirname(worktreePath), { recursive: true });
    const targetBranch = options.targetBranch ?? baseBranch;
    if (targetBranch !== baseBranch && !(await branchExists(mainCheckout, targetBranch))) {
      await git(mainCheckout, ["branch", targetBranch, `refs/heads/${baseBranch}`]);
    }
    const targetSha = (await git(mainCheckout, ["rev-parse", "--verify", `refs/heads/${targetBranch}^{commit}`])).trim();
    if (!(await branchExists(mainCheckout, branch))) {
      const startSha =
        options.startBranch && (await branchExists(mainCheckout, options.startBranch))
          ? (await git(mainCheckout, ["rev-parse", "--verify", `refs/heads/${options.startBranch}^{commit}`])).trim()
          : targetSha;
      await git(mainCheckout, ["worktree", "add", "-b", branch, worktreePath, startSha]);
      return { path: worktreePath, branch, baseSha: targetSha };
    }
    const baseSha = (await git(mainCheckout, ["merge-base", `refs/heads/${branch}`, targetSha])).trim();
    await git(mainCheckout, ["worktree", "prune"]);
    const linkedAt = await worktreePathOfBranch(mainCheckout, branch);
    if (linkedAt === undefined) {
      await git(mainCheckout, ["worktree", "add", worktreePath, branch]);
    } else if ((await realpathOrSelf(linkedAt)) !== (await realpathOrSelf(worktreePath))) {
      throw new Error(`branch ${branch} is already checked out in ${linkedAt}, not in ${worktreePath}`);
    }
    return { path: worktreePath, branch, baseSha };
  });
}

/** The path of the linked worktree that has the branch checked out, or undefined when none does. */
async function worktreePathOfBranch(mainCheckout: string, branch: string): Promise<string | undefined> {
  const listing = await git(mainCheckout, ["worktree", "list", "--porcelain"]);
  for (const entry of listing.split("\n\n")) {
    const lines = entry.split("\n");
    const worktree = lines.find((l) => l.startsWith("worktree "));
    if (worktree && lines.includes(`branch refs/heads/${branch}`)) return worktree.slice("worktree ".length);
  }
  return undefined;
}

async function realpathOrSelf(p: string): Promise<string> {
  return realpath(p).catch(() => p);
}

export async function branchExists(mainCheckout: string, branch: string): Promise<boolean> {
  return (await gitRaw(mainCheckout, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}^{commit}`])).code === 0;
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
  /** The branch the run merges into; the diff starts at the merge base with it when `baseSha` is not set. */
  targetBranch: string;
  /**
   * The run's fork point. When set, the diff starts from the merge base of this commit
   * and the branch, so a run already merged into base still shows its own changes.
   */
  baseSha?: string;
  /**
   * A commit to diff instead of the branch tip, for a run whose branch was deleted after it
   * was merged: the merge commit's second parent is the branch tip as it was merged.
   */
  headCommit?: string;
}

/** Revision suffix naming a merge commit's second parent, the merged branch's tip. */
export const MERGED_BRANCH_PARENT = "^2";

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

/** Diff of a run branch (or `headCommit`) against its merge base with the run's fork point, or else the target branch. */
export function diffRun(options: DiffRunOptions): Promise<RunDiff> {
  const { mainCheckout, branch, targetBranch, baseSha, headCommit } = options;
  return withMainCheckout(mainCheckout, options.mutex, async () => {
    const base = baseSha ?? `refs/heads/${targetBranch}`;
    const head = headCommit ?? `refs/heads/${branch}`;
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

/**
 * Why a merge commit could not advance its target: the main checkout is not on base, git refused the
 * fast-forward, or (for a feature branch) the target is checked out in a worktree.
 */
export type WaitingReason = "main-not-on-base" | "local-changes" | "target-checked-out";

/** What a merge-time check of the merged tree reports. */
export type MergeCheckResult = { passed: true } | { passed: false; detail: string };

/** Where a merge-time check runs: the temporary worktree holding the merge commit. */
export interface MergeCheckContext {
  worktreePath: string;
  mergeSha: string;
}

export type MergeResult =
  | {
      status: "merged";
      mergeSha: string;
      previousBaseSha: string;
      /** True when the merge-time check ran (base had moved since the run branch's fork point) and passed. */
      checked: boolean;
    }
  | { status: "up-to-date" }
  | {
      status: "waiting";
      reason: WaitingReason;
      mergeSha: string;
      /** Ref keeping the otherwise unreferenced merge commit alive while it waits. */
      ref: string;
      currentBranch: string | null;
      /** Git's own message when it refused the fast-forward. */
      detail?: string;
      /** The worktree that has the target branch checked out, for `target-checked-out`. */
      worktree?: string;
    }
  | { status: "checks-failed"; mergeSha: string; detail: string }
  | { status: "conflict"; files: string[] };

export interface MergeRunOptions extends MutexOption {
  mainCheckout: string;
  factoryHome: string;
  branch: string;
  /** The branch the run merges into: the base branch or a feature branch. */
  targetBranch: string;
  /**
   * The base branch. A target equal to it is advanced by fast-forwarding the main checkout, which must
   * be on it; any other target (a feature branch) has its ref moved with a compare-and-set update and
   * is refused while any worktree has it checked out.
   */
  baseBranch: string;
  message: string;
  /**
   * Runs in the temporary merge worktree, outside the main-checkout mutex, when the target has moved since
   * the run branch's fork point (the merge base differs from the target tip). The target advances only when it passes.
   */
  checkMerged?: (context: MergeCheckContext) => Promise<MergeCheckResult>;
}

/** The merge is rebuilt when the target moves while the check runs; it gives up after this many builds. */
export const MAX_MERGE_BUILDS = 5;

async function removeTempWorktree(mainCheckout: string, tempPath: string, tempRoot: string): Promise<void> {
  await gitRaw(mainCheckout, ["worktree", "remove", "--force", tempPath]);
  await rm(tempRoot, { recursive: true, force: true });
  await gitRaw(mainCheckout, ["worktree", "prune"]);
}

/** The worktree (the main checkout included) that has the branch checked out, if any. */
async function worktreeHolding(mainCheckout: string, branch: string): Promise<string | undefined> {
  const listing = await git(mainCheckout, ["worktree", "list", "--porcelain"]);
  let current: string | undefined;
  for (const line of listing.split("\n")) {
    if (line.startsWith(WORKTREE_LIST_PREFIX)) current = line.slice(WORKTREE_LIST_PREFIX.length);
    else if (line === `${WORKTREE_BRANCH_PREFIX}refs/heads/${branch}`) return current;
  }
  return undefined;
}

interface BuiltMerge {
  baseTip: string;
  mergeSha: string;
  baseMoved: boolean;
  tempPath: string;
  tempRoot: string;
}

/**
 * Merges a run branch into its target with a merge commit built in a temporary detached worktree of the
 * target tip. For the base branch it then fast-forwards the main checkout with `git merge --ff-only` and lets git decide:
 * local edits block it only when the merge changes a file that has them (or an untracked file is in
 * the way); a main checkout off base blocks it too. The main checkout's branch and working tree are
 * untouched except by that fast-forward. When base moved since the branch forked and `checkMerged`
 * is given, it runs on the merge commit with the mutex released; if base moves again meanwhile the
 * merge is rebuilt and checked again. For any other target the branch ref moves with `git update-ref`
 * expecting the tip the merge was built on, so a target that moved meanwhile means a rebuild, and no
 * checkout is touched.
 */
export async function mergeRun(options: MergeRunOptions): Promise<MergeResult> {
  const { mainCheckout, factoryHome, branch, targetBranch, baseBranch, message, checkMerged } = options;
  const viaRef = targetBranch !== baseBranch;
  const locked = <T>(fn: () => Promise<T>): Promise<T> => withMainCheckout(mainCheckout, options.mutex, fn);
  const ref = `${PENDING_MERGE_REF_PREFIX}${branch}`;
  const readBaseTip = async (): Promise<string> =>
    (await git(mainCheckout, ["rev-parse", "--verify", `refs/heads/${targetBranch}^{commit}`])).trim();
  const cleanup = (built: BuiltMerge): Promise<void> => removeTempWorktree(mainCheckout, built.tempPath, built.tempRoot);

  /** Builds the merge commit; the caller holds the mutex. The temporary worktree stays only when this returns a BuiltMerge. */
  const build = async (): Promise<BuiltMerge | MergeResult> => {
    await gitRaw(mainCheckout, ["update-ref", "-d", ref]);
    const baseTip = await readBaseTip();
    const mergeBase = (await git(mainCheckout, ["merge-base", `refs/heads/${branch}`, baseTip])).trim();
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
        await removeTempWorktree(mainCheckout, tempPath, tempRoot);
        return { status: "conflict", files };
      }
      mergeSha = (await git(tempPath, ["rev-parse", "HEAD"])).trim();
    } catch (err) {
      await removeTempWorktree(mainCheckout, tempPath, tempRoot);
      throw err;
    }
    if (mergeSha === baseTip) {
      await removeTempWorktree(mainCheckout, tempPath, tempRoot);
      return { status: "up-to-date" };
    }
    return { baseTip, mergeSha, baseMoved: mergeBase !== baseTip, tempPath, tempRoot };
  };

  /** Keeps the merge commit reachable and reports why base did not advance. */
  const waiting = async (
    mergeSha: string,
    reason: WaitingReason,
    currentBranch: string | null,
    detail?: string,
    worktree?: string,
  ): Promise<MergeResult> => {
    await git(mainCheckout, ["update-ref", ref, mergeSha]);
    return { status: "waiting", reason, mergeSha, ref, currentBranch, ...(detail ? { detail } : {}), ...(worktree ? { worktree } : {}) };
  };

  /** Why the target cannot advance right now (the main checkout is off base, or a worktree has the feature branch), if it cannot; the caller holds the mutex. */
  const blocked = async (mergeSha: string): Promise<MergeResult | undefined> => {
    if (viaRef) {
      const holder = await worktreeHolding(mainCheckout, targetBranch);
      return holder === undefined ? undefined : waiting(mergeSha, "target-checked-out", null, undefined, holder);
    }
    const status = await readMainCheckoutStatus(mainCheckout, baseBranch);
    return status.onBase ? undefined : waiting(mergeSha, "main-not-on-base", status.currentBranch);
  };

  /** Fast-forwards the main checkout to the merge commit; the caller holds the mutex. Returns "rebuild" when base is no longer the tip the merge was built on. */
  const advance = async (built: BuiltMerge, checked: boolean): Promise<MergeResult | "rebuild"> => {
    const stillBuiltOnTip = (await readBaseTip()) === built.baseTip;
    await cleanup(built);
    if (!stillBuiltOnTip) return "rebuild";
    const { mergeSha, baseTip } = built;
    const refused = await blocked(mergeSha);
    if (refused) return refused;
    if (viaRef) {
      const moved = await gitRaw(mainCheckout, ["update-ref", `refs/heads/${targetBranch}`, mergeSha, baseTip]);
      return moved.code === 0 ? { status: "merged", mergeSha, previousBaseSha: baseTip, checked } : "rebuild";
    }
    const status = await readMainCheckoutStatus(mainCheckout, baseBranch);
    const advanced = await gitRaw(mainCheckout, ["merge", "--ff-only", mergeSha]);
    if (advanced.code !== 0) {
      return waiting(mergeSha, "local-changes", status.currentBranch, advanced.stderr.trim() || advanced.stdout.trim());
    }
    return { status: "merged", mergeSha, previousBaseSha: baseTip, checked };
  };

  for (let attempt = 1; attempt <= MAX_MERGE_BUILDS; attempt++) {
    const first = await locked(async (): Promise<BuiltMerge | MergeResult | "rebuild"> => {
      const built = await build();
      if (!("tempPath" in built)) return built;
      if (!(built.baseMoved && checkMerged)) return advance(built, false);
      // Off base: refuse now instead of running minutes of checks first.
      const refused = await blocked(built.mergeSha);
      if (refused) {
        await cleanup(built);
        return refused;
      }
      return built;
    });
    if (first === "rebuild") continue;
    if (!("tempPath" in first)) return first;

    let check: MergeCheckResult;
    try {
      check = await checkMerged!({ worktreePath: first.tempPath, mergeSha: first.mergeSha });
    } catch (err) {
      await locked(() => cleanup(first));
      throw err;
    }
    if (!check.passed) {
      await locked(() => cleanup(first));
      return { status: "checks-failed", mergeSha: first.mergeSha, detail: check.detail };
    }
    const final = await locked(() => advance(first, true));
    if (final !== "rebuild") return final;
  }
  throw new Error(`${targetBranch} kept moving: the merge was rebuilt ${MAX_MERGE_BUILDS} times without advancing it`);
}

// ---- merge helpers ----

/** Column where the path starts in a `git status --porcelain` line (two status letters and a space). */
const PORCELAIN_PATH_OFFSET = 3;
const WORKTREE_LIST_PREFIX = "worktree ";
const WORKTREE_BRANCH_PREFIX = "branch ";

/** Tracked files with staged or unstaged changes in a worktree, as listed by `git status --porcelain`; untracked files are not checked. */
export async function listUncommittedChanges(worktreePath: string): Promise<string[]> {
  const porcelain = await git(worktreePath, ["status", "--porcelain", "--untracked-files=no"]);
  return porcelain
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => line.slice(PORCELAIN_PATH_OFFSET));
}

/**
 * Removes the temporary merge worktrees an interrupted merge left under the factory home's merge
 * temp folder, for one project's main checkout, and prunes git's worktree records. Returns the
 * removed worktree paths.
 */
export function removeStaleMergeWorktrees(options: MutexOption & { mainCheckout: string; factoryHome: string }): Promise<string[]> {
  const { mainCheckout, factoryHome } = options;
  return withMainCheckout(mainCheckout, options.mutex, async () => {
    const tempParent = await realpath(path.join(factoryHome, MERGE_TEMP_DIR)).catch(() => undefined);
    const removed: string[] = [];
    if (tempParent !== undefined) {
      const listing = await git(mainCheckout, ["worktree", "list", "--porcelain"]);
      const registered = listing
        .split("\n")
        .filter((line) => line.startsWith(WORKTREE_LIST_PREFIX))
        .map((line) => line.slice(WORKTREE_LIST_PREFIX.length));
      for (const tempPath of registered) {
        const tempRoot = path.dirname(tempPath);
        if (path.dirname(tempRoot) !== tempParent) continue;
        await gitRaw(mainCheckout, ["worktree", "remove", "--force", tempPath]);
        await rm(tempRoot, { recursive: true, force: true });
        removed.push(tempPath);
      }
    }
    await gitRaw(mainCheckout, ["worktree", "prune"]);
    return removed;
  });
}

// ---- merge commit lookup and path commits ----

export interface FindMergeCommitOptions extends MutexOption {
  mainCheckout: string;
  targetBranch: string;
  branch: string;
  /** How many first-parent commits of the target to search. */
  limit: number;
}

/**
 * The commit on the target's first-parent line that merged the branch (its second parent is the branch tip),
 * or the branch tip when none does (a fast-forward or a rebase merged it). When the branch itself no longer
 * exists (deleted after its merge) the commit cannot be identified, so the target's current tip is returned;
 * that is a stand-in, not the merge commit, and callers that have the merge sha recorded should use that.
 */
export function findMergeCommit(options: FindMergeCommitOptions): Promise<string> {
  const { mainCheckout, targetBranch, branch, limit } = options;
  return withMainCheckout(mainCheckout, options.mutex, async () => {
    const tipRaw = await gitRaw(mainCheckout, ["rev-parse", "--verify", "--quiet", `refs/heads/${branch}^{commit}`]);
    // A branch that was already deleted after its merge cannot be matched to a merge commit; the target tip contains it.
    if (tipRaw.code !== 0) return (await git(mainCheckout, ["rev-parse", "--verify", `refs/heads/${targetBranch}^{commit}`])).trim();
    const tip = tipRaw.stdout.trim();
    const listing = await git(mainCheckout, [
      "log",
      "--first-parent",
      "--merges",
      "-n",
      String(limit),
      "--format=%H %P",
      `refs/heads/${targetBranch}`,
    ]);
    for (const line of listing.split("\n")) {
      const [sha, , secondParent] = line.trim().split(" ");
      if (sha && secondParent === tip) return sha;
    }
    return tip;
  });
}

export interface CommitPathsOptions extends MutexOption {
  mainCheckout: string;
  baseBranch: string;
  /** Paths relative to the main checkout. */
  paths: readonly string[];
  message: string;
}

/**
 * Commits only the given paths in the main checkout, leaving every other uncommitted edit (staged or
 * not) as it was. Returns the commit sha, or null when the paths have no changes or the main checkout
 * is not on base (a commit would land on the wrong branch).
 */
export function commitPaths(options: CommitPathsOptions): Promise<string | null> {
  const { mainCheckout, baseBranch, paths, message } = options;
  return withMainCheckout(mainCheckout, options.mutex, async () => {
    const status = await readMainCheckoutStatus(mainCheckout, baseBranch);
    if (!status.onBase) return null;
    const changed = await git(mainCheckout, ["status", "--porcelain", "--", ...paths]);
    if (changed.trim() === "") return null;
    await git(mainCheckout, ["add", "--", ...paths]);
    await git(mainCheckout, ["commit", "--only", "-m", message, "--", ...paths]);
    return (await git(mainCheckout, ["rev-parse", "HEAD"])).trim();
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

// ---- feature branch close-out ----

export interface FinishFeatureBranchOptions extends MutexOption {
  mainCheckout: string;
  featureBranch: string;
  /** The merge commit that took the parent run branch into the target. */
  mergeSha: string;
  /** Lists at most this many unmerged commits. */
  limit: number;
}

export type FinishFeatureBranchResult =
  | { status: "deleted" | "missing" }
  | { status: "kept"; unmerged: string[] };

/**
 * Deletes the feature branch when its tip is an ancestor of the merge commit; otherwise keeps it and
 * lists the commits the merge does not contain. A branch that is already gone reports "missing".
 */
export function finishFeatureBranch(options: FinishFeatureBranchOptions): Promise<FinishFeatureBranchResult> {
  const { mainCheckout, featureBranch, mergeSha, limit } = options;
  return withMainCheckout(mainCheckout, options.mutex, async () => {
    if (!(await branchExists(mainCheckout, featureBranch))) return { status: "missing" };
    const contained = await gitRaw(mainCheckout, ["merge-base", "--is-ancestor", `refs/heads/${featureBranch}`, mergeSha]);
    if (contained.code === 0) {
      await git(mainCheckout, ["branch", "-D", featureBranch]);
      return { status: "deleted" };
    }
    const listing = await git(mainCheckout, ["log", "-n", String(limit), "--format=%h %s", `${mergeSha}..refs/heads/${featureBranch}`]);
    return { status: "kept", unmerged: listing.split("\n").filter((l) => l !== "") };
  });
}

// ---- temporary worktree at a commit ----

export interface DetachedWorktreeOptions extends MutexOption {
  mainCheckout: string;
  worktreePath: string;
}

/** Checks the commit out, detached, in a new linked worktree at worktreePath; an old worktree at that path is replaced. */
export function addDetachedWorktree(options: DetachedWorktreeOptions & { sha: string }): Promise<void> {
  const { mainCheckout, worktreePath, sha } = options;
  return withMainCheckout(mainCheckout, options.mutex, async () => {
    await removeDetachedWorktreeLocked(mainCheckout, worktreePath);
    await mkdir(path.dirname(worktreePath), { recursive: true });
    await git(mainCheckout, ["worktree", "add", "--detach", worktreePath, sha]);
  });
}

async function removeDetachedWorktreeLocked(mainCheckout: string, worktreePath: string): Promise<void> {
  await gitRaw(mainCheckout, ["worktree", "remove", "--force", worktreePath]);
  await rm(worktreePath, { recursive: true, force: true });
  await gitRaw(mainCheckout, ["worktree", "prune"]);
}

/** Removes a worktree made by addDetachedWorktree. Missing pieces are ignored. */
export function removeDetachedWorktree(options: DetachedWorktreeOptions): Promise<void> {
  return withMainCheckout(options.mainCheckout, options.mutex, () => removeDetachedWorktreeLocked(options.mainCheckout, options.worktreePath));
}
