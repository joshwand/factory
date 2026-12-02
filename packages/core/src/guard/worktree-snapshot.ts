import { createHash } from "node:crypto";
import { lstat, readdir, readFile, readlink } from "node:fs/promises";
import path from "node:path";
import { git, gitRaw } from "../git/exec.js";

/** Marker recorded for a path that git lists but that is no longer on disk. */
const GONE = "gone";
/** Marker recorded for a path that is neither a regular file nor a symlink (a nested repository, for example). */
const OPAQUE = "opaque";
/** Flag `git ls-files -v` prints for an ordinary tracked file; any other flag (assume-unchanged, skip-worktree, ...) hides edits from `git status`. */
const ORDINARY_FLAG = "H";
/** Hash recorded for a file or folder that does not exist. */
const ABSENT = "absent";
const EXCLUDE_FILE = "info/exclude";
const HOOKS_DIR = "hooks";
/** Names under which changes to the shared git dir are reported. */
export const SHARED_EXCLUDE_LABEL = "info/exclude in the shared git dir";
export const SHARED_HOOKS_LABEL = "hooks in the shared git dir";

/**
 * What a worktree looked like at one moment: the commit and branch HEAD pointed at, for every path git
 * lists as changed, untracked and not ignored its status code and a hash of its content, for every
 * tracked file flagged assume-unchanged or skip-worktree its flag and content hash, and hashes of the
 * shared git dir's `info/exclude` and `hooks` folder. Git-ignored files (node_modules, dist) are not part
 * of it. Plain data, so it can be stored as JSON.
 */
export interface WorktreeSnapshot {
  head: string;
  /** The branch ref HEAD names, or the empty string when HEAD is detached. */
  symbolicRef: string;
  /** Path to status code and content hash. */
  entries: Record<string, string>;
  /** Path to flag and content hash, for tracked files `git ls-files -v` flags other than ordinary. */
  flagged: Record<string, string>;
  excludeHash: string;
  hooksHash: string;
}

async function contentKey(worktreePath: string, relative: string): Promise<string> {
  const full = path.join(worktreePath, relative);
  let info;
  try {
    info = await lstat(full);
  } catch {
    return GONE;
  }
  const hash = createHash("sha256");
  if (info.isSymbolicLink()) hash.update(await readlink(full));
  else if (info.isFile()) hash.update(await readFile(full));
  else return OPAQUE;
  return hash.digest("hex");
}

/** Reads the paths from `git status --porcelain -z`: each entry is `XY path`, and a rename or copy adds the old path as the next entry. */
function parseStatus(raw: string): Array<{ code: string; path: string }> {
  const tokens = raw.split("\0").filter((t) => t.length > 0);
  const out: Array<{ code: string; path: string }> = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    const code = token.slice(0, 2);
    out.push({ code, path: token.slice(3) });
    if (code.includes("R") || code.includes("C")) {
      i += 1;
      if (tokens[i] !== undefined) out.push({ code: `${code}<`, path: tokens[i]! });
    }
  }
  return out;
}

async function hashFileOrAbsent(file: string): Promise<string> {
  try {
    return createHash("sha256").update(await readFile(file)).digest("hex");
  } catch {
    return ABSENT;
  }
}

/** Hash of every file under a folder: names and contents, in name order. */
async function hashTree(root: string): Promise<string> {
  const hash = createHash("sha256");
  const walk = async (dir: string, prefix: string): Promise<void> => {
    let names: string[];
    try {
      names = (await readdir(dir)).sort();
    } catch {
      return;
    }
    for (const name of names) {
      const rel = `${prefix}${name}`;
      const info = await lstat(path.join(dir, name));
      hash.update(`${rel}\0`);
      if (info.isDirectory()) await walk(path.join(dir, name), `${rel}/`);
      else hash.update(await contentKey(dir, name));
    }
  };
  await walk(root, "");
  return hash.digest("hex");
}

/** Tracked files whose `git ls-files -v` flag is not the ordinary one, with the flag. */
async function flaggedFiles(worktreePath: string): Promise<Array<{ flag: string; path: string }>> {
  const raw = await git(worktreePath, ["ls-files", "-v", "-z"]);
  return raw
    .split("\0")
    .filter((t) => t.length > 0)
    .map((t) => ({ flag: t.slice(0, 1), path: t.slice(2) }))
    .filter((f) => f.flag !== ORDINARY_FLAG);
}

/** Records the state described on WorktreeSnapshot. */
export async function snapshotWorktree(worktreePath: string): Promise<WorktreeSnapshot> {
  const head = (await git(worktreePath, ["rev-parse", "HEAD"])).trim();
  const symbolic = await gitRaw(worktreePath, ["symbolic-ref", "-q", "HEAD"]);
  const status = await git(worktreePath, ["status", "--porcelain", "-z", "--untracked-files=all", "--ignore-submodules=none"]);
  const entries: Record<string, string> = {};
  for (const entry of parseStatus(status)) {
    entries[entry.path] = `${entry.code}:${await contentKey(worktreePath, entry.path)}`;
  }
  const flagged: Record<string, string> = {};
  for (const file of await flaggedFiles(worktreePath)) {
    flagged[file.path] = `${file.flag}:${await contentKey(worktreePath, file.path)}`;
  }
  const commonDir = path.resolve(worktreePath, (await git(worktreePath, ["rev-parse", "--git-common-dir"])).trim());
  return {
    head,
    symbolicRef: symbolic.code === 0 ? symbolic.stdout.trim() : "",
    entries,
    flagged,
    excludeHash: await hashFileOrAbsent(path.join(commonDir, EXCLUDE_FILE)),
    hooksHash: await hashTree(path.join(commonDir, HOOKS_DIR)),
  };
}

/**
 * What differs between two snapshots, sorted and empty when nothing does: files that became changed,
 * untracked or deleted, files that stopped being so, files whose content changed again, files whose
 * assume-unchanged or skip-worktree flag or content changed, the shared git dir's exclude file or hooks,
 * the branch HEAD names, and, when HEAD moved, every path the commits touched.
 */
export async function worktreeChanges(worktreePath: string, before: WorktreeSnapshot, after: WorktreeSnapshot): Promise<string[]> {
  const changed = new Set<string>();
  const differing = (was: Record<string, string>, now: Record<string, string>) => {
    for (const [file, key] of Object.entries(now)) if (was[file] !== key) changed.add(file);
    for (const file of Object.keys(was)) if (!(file in now)) changed.add(file);
  };
  differing(before.entries, after.entries);
  differing(before.flagged, after.flagged);
  if (before.excludeHash !== after.excludeHash) changed.add(SHARED_EXCLUDE_LABEL);
  if (before.hooksHash !== after.hooksHash) changed.add(SHARED_HOOKS_LABEL);
  if (before.symbolicRef !== after.symbolicRef) {
    changed.add(`HEAD now names ${after.symbolicRef || "no branch (detached)"}, was ${before.symbolicRef || "detached"}`);
  }
  if (before.head !== after.head) {
    const names = await git(worktreePath, ["diff", "--name-only", "-z", before.head, after.head]);
    for (const file of names.split("\0").filter((n) => n.length > 0)) changed.add(file);
    if (changed.size === 0) changed.add(`HEAD moved from ${before.head} to ${after.head}`);
  }
  return [...changed].sort();
}
