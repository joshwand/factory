import path from "node:path";
import { gitRaw } from "../git/exec.js";
import type { DiffHunkCitation } from "./verify-report.js";

/** Outcome of checking one diff hunk a verify report cites. */
export type HunkCheck = { ok: true } | { ok: false; reason: string };

/** The new-file side of a unified diff hunk header: `@@ -a,b +c,d @@`. Counts default to 1 when left out. */
const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;
const NUL = "\0";
const PARENT_SEGMENT = "..";

/** A stretch of lines in the new file that a diff added or changed; `count` 0 marks a pure deletion at `start`. */
interface ChangedRange {
  start: number;
  count: number;
}

/** True when the path is relative, free of NUL and backslash, and has no `..` segment, so it cannot leave the repo. */
export function isRepoRelativePath(cited: string): boolean {
  if (cited.length === 0 || cited.includes(NUL) || cited.includes("\\")) return false;
  if (path.isAbsolute(cited) || /^[A-Za-z]:/.test(cited) || cited.startsWith("~")) return false;
  return !cited.split("/").includes(PARENT_SEGMENT);
}

/** The changed ranges of one file in the new file, read from `git diff -U0` output. */
export function parseChangedRanges(diff: string): ChangedRange[] {
  const ranges: ChangedRange[] = [];
  for (const line of diff.split("\n")) {
    const match = HUNK_HEADER.exec(line);
    if (match) ranges.push({ start: Number(match[1]), count: match[2] === undefined ? 1 : Number(match[2]) });
  }
  return ranges;
}

/** True when the cited lines include a line the diff added or changed, or the spot where it deleted lines. */
function overlaps(range: ChangedRange, startLine: number, endLine: number): boolean {
  if (range.count === 0) return startLine <= range.start + 1 && endLine >= range.start;
  return startLine <= range.start + range.count - 1 && endLine >= range.start;
}

export const HUNK_REASONS = {
  badPath: "the path is not a plain path relative to the repo root",
  badRange: "the start line is after the end line",
  noFile: "the file does not exist in the worktree",
  notChanged: "the file has no changed lines in those line numbers since the base commit",
  gitFailed: (detail: string): string => `git could not diff the file: ${detail}`,
} as const;

/**
 * Checks a cited hunk against the run's diff: the path stays inside the repo, the file exists at the run's
 * commit and the cited lines include at least one line changed since `baseSha`.
 */
export async function checkDiffHunk(worktreePath: string, baseSha: string, hunk: DiffHunkCitation): Promise<HunkCheck> {
  if (!isRepoRelativePath(hunk.path)) return { ok: false, reason: HUNK_REASONS.badPath };
  if (hunk.startLine > hunk.endLine) return { ok: false, reason: HUNK_REASONS.badRange };
  const exists = await gitRaw(worktreePath, ["cat-file", "-e", `HEAD:${hunk.path}`]);
  if (exists.code !== 0) return { ok: false, reason: HUNK_REASONS.noFile };
  const diff = await gitRaw(worktreePath, ["diff", "-U0", "--no-color", baseSha, "HEAD", "--", hunk.path]);
  if (diff.code !== 0) return { ok: false, reason: HUNK_REASONS.gitFailed(diff.stderr.trim()) };
  const changed = parseChangedRanges(diff.stdout).some((r) => overlaps(r, hunk.startLine, hunk.endLine));
  return changed ? { ok: true } : { ok: false, reason: HUNK_REASONS.notChanged };
}

/** The citation as a short label, such as `src/a.ts:10-12`. */
export const hunkLabel = (hunk: DiffHunkCitation): string => `${hunk.path}:${hunk.startLine}-${hunk.endLine}`;
