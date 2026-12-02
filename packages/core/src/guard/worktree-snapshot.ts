import { createHash } from "node:crypto";
import { lstat, readFile, readlink } from "node:fs/promises";
import path from "node:path";
import { git } from "../git/exec.js";

/** Marker recorded for a path that git lists but that is no longer on disk. */
const GONE = "gone";
/** Marker recorded for a path that is neither a regular file nor a symlink (a nested repository, for example). */
const OPAQUE = "opaque";

/**
 * What a worktree looked like at one moment: the commit HEAD pointed at, and for every path git lists as
 * changed, untracked and not ignored, its status code and a hash of its content. Git-ignored files
 * (node_modules, dist) are not part of it.
 */
export interface WorktreeSnapshot {
  head: string;
  /** Path to status code and content hash. */
  entries: ReadonlyMap<string, string>;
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

/** Records HEAD and the content of every changed or untracked, non-ignored path of the worktree. */
export async function snapshotWorktree(worktreePath: string): Promise<WorktreeSnapshot> {
  const head = (await git(worktreePath, ["rev-parse", "HEAD"])).trim();
  const status = await git(worktreePath, ["status", "--porcelain", "-z", "--untracked-files=all"]);
  const entries = new Map<string, string>();
  for (const entry of parseStatus(status)) {
    entries.set(entry.path, `${entry.code}:${await contentKey(worktreePath, entry.path)}`);
  }
  return { head, entries };
}

/**
 * The paths whose state differs between two snapshots: files that became changed, untracked or deleted,
 * files that stopped being so, files whose content changed again, and, when HEAD moved, every path the
 * commits touched. Sorted; empty when the worktree is as it was.
 */
export async function worktreeChanges(worktreePath: string, before: WorktreeSnapshot, after: WorktreeSnapshot): Promise<string[]> {
  const changed = new Set<string>();
  for (const [file, key] of after.entries) if (before.entries.get(file) !== key) changed.add(file);
  for (const file of before.entries.keys()) if (!after.entries.has(file)) changed.add(file);
  if (before.head !== after.head) {
    const names = await git(worktreePath, ["diff", "--name-only", "-z", before.head, after.head]);
    for (const file of names.split("\0").filter((n) => n.length > 0)) changed.add(file);
    if (changed.size === 0) changed.add(`HEAD moved from ${before.head} to ${after.head}`);
  }
  return [...changed].sort();
}
