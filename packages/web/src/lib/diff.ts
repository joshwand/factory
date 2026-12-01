export type DiffFileStatus = "added" | "deleted" | "modified" | "renamed" | "binary" | "typechange";
export type DiffLineKind = "add" | "del" | "context" | "meta";

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
  oldNo?: number;
  newNo?: number;
}

export interface DiffHunk {
  header: string;
  lines: DiffLine[];
}

export interface DiffFile {
  oldPath: string;
  newPath: string;
  status: DiffFileStatus;
  additions: number;
  deletions: number;
  hunks: DiffHunk[];
  /** Set when the file's permission bits changed. */
  modeChange?: { from: string; to: string };
}

/** One entry of the server's file list (core's FileDiffStat). */
export interface DiffFileStat {
  path: string;
  oldPath?: string;
  status: string;
  added: number;
  deleted: number;
}

export interface ParsedDiff {
  files: DiffFile[];
  /** False when the server's file list could not be paired with the diff blocks, so paths are best effort. */
  matched: boolean;
}

const FILE_HEADER_PREFIX = "diff --git ";
const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
const NULL_PATH = "/dev/null";
const NO_NEWLINE_MARKER = "\\";
const RENAME_FROM = "rename from ";
const RENAME_TO = "rename to ";
const OLD_MODE = "old mode ";
const NEW_MODE = "new mode ";
const STATUS_BY_LETTER: Readonly<Record<string, DiffFileStatus>> = { A: "added", M: "modified", D: "deleted", R: "renamed", T: "typechange" };
const TYPE_CHANGE_LETTER = "T";
/** Git writes a type change (for example file to symlink) as a delete block followed by an add block. */
const TYPE_CHANGE_BLOCKS = 2;
const SIMPLE_ESCAPES: Readonly<Record<string, number>> = { n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11, '"': 34, "\\": 92 };

/** Decodes git's C-style quoting of a path (octal bytes are UTF-8); unquoted text is returned as is. */
export function unquoteGitPath(value: string): string {
  if (value.length < 2 || !value.startsWith('"') || !value.endsWith('"')) return value;
  const inner = value.slice(1, -1);
  const bytes: number[] = [];
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]!;
    if (ch !== "\\") {
      bytes.push(...new TextEncoder().encode(ch));
      continue;
    }
    const octal = /^[0-7]{3}/.exec(inner.slice(i + 1));
    if (octal) {
      bytes.push(parseInt(octal[0], 8));
      i += 3;
    } else {
      const simple = SIMPLE_ESCAPES[inner[i + 1] ?? ""];
      if (simple !== undefined) bytes.push(simple);
      i += 1;
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

/** Strips the `a/` or `b/` prefix and any trailing tab from a ---/+++ path; /dev/null stays as is. */
function headerPath(value: string): string {
  const trimmed = unquoteGitPath(value.replace(/\t.*$/, ""));
  return trimmed.startsWith("a/") || trimmed.startsWith("b/") ? trimmed.slice(2) : trimmed;
}

/** Best-effort paths from a `diff --git` line: works for unchanged names (`a/P b/P`), else the raw text. */
function pathsFromHeader(line: string): { oldPath: string; newPath: string } {
  const rest = line.slice(FILE_HEADER_PREFIX.length);
  const quoted = /^("(?:[^"\\]|\\.)*") ("(?:[^"\\]|\\.)*")$/.exec(rest);
  if (quoted) return { oldPath: headerPath(quoted[1]!), newPath: headerPath(quoted[2]!) };
  const half = (rest.length - 1) / 2;
  if (Number.isInteger(half) && rest[half] === " " && rest.startsWith("a/") && rest.slice(half + 1).startsWith("b/")) {
    const a = rest.slice(2, half);
    const b = rest.slice(half + 3);
    if (a === b) return { oldPath: a, newPath: b };
  }
  return { oldPath: rest, newPath: rest };
}

/** Splits a unified diff into blocks, each starting at a line that begins with `diff --git `. */
function splitBlocks(unified: string): string[][] {
  const blocks: string[][] = [];
  for (const line of unified.split("\n")) {
    if (line.startsWith(FILE_HEADER_PREFIX)) blocks.push([line]);
    else blocks.at(-1)?.push(line);
  }
  return blocks;
}

/** Parses one block's hunks, line numbers, mode change and header-derived hints. */
function parseBlock(block: string[]): DiffFile {
  const file: DiffFile = { ...pathsFromHeader(block[0]!), status: "modified", additions: 0, deletions: 0, hunks: [] };
  let hunk: DiffHunk | null = null;
  let oldNo = 0;
  let newNo = 0;
  let isNew = false;
  let isDeleted = false;
  let oldMode: string | undefined;
  let newMode: string | undefined;

  for (const line of block.slice(1)) {
    if (hunk === null) {
      if (line.startsWith("new file mode")) isNew = true;
      else if (line.startsWith("deleted file mode")) isDeleted = true;
      else if (line.startsWith(OLD_MODE)) oldMode = line.slice(OLD_MODE.length).trim();
      else if (line.startsWith(NEW_MODE)) newMode = line.slice(NEW_MODE.length).trim();
      else if (line.startsWith(RENAME_FROM)) file.oldPath = unquoteGitPath(line.slice(RENAME_FROM.length));
      else if (line.startsWith(RENAME_TO)) file.newPath = unquoteGitPath(line.slice(RENAME_TO.length));
      else if (line.startsWith("Binary files ") || line.startsWith("GIT binary patch")) file.status = "binary";
      else if (line.startsWith("--- ")) {
        const p = headerPath(line.slice(4));
        if (p !== NULL_PATH) file.oldPath = p;
      } else if (line.startsWith("+++ ")) {
        const p = headerPath(line.slice(4));
        if (p !== NULL_PATH) file.newPath = p;
      }
      if (file.status !== "binary") {
        if (isNew) file.status = "added";
        else if (isDeleted) file.status = "deleted";
        else if (file.oldPath !== file.newPath) file.status = "renamed";
      }
    }

    const at = HUNK_HEADER.exec(line);
    if (at) {
      hunk = { header: line, lines: [] };
      file.hunks.push(hunk);
      oldNo = Number(at[1]);
      newNo = Number(at[2]);
      continue;
    }
    if (hunk === null) continue;

    if (line.startsWith("+")) {
      hunk.lines.push({ kind: "add", text: line.slice(1), newNo: newNo++ });
      file.additions += 1;
    } else if (line.startsWith("-")) {
      hunk.lines.push({ kind: "del", text: line.slice(1), oldNo: oldNo++ });
      file.deletions += 1;
    } else if (line.startsWith(" ")) {
      hunk.lines.push({ kind: "context", text: line.slice(1), oldNo: oldNo++, newNo: newNo++ });
    } else if (line.startsWith(NO_NEWLINE_MARKER)) {
      hunk.lines.push({ kind: "meta", text: line });
    }
  }
  if (oldMode !== undefined && newMode !== undefined) file.modeChange = { from: oldMode, to: newMode };
  return file;
}

/**
 * Parses git's unified diff into per-file entries. Blocks split at every `diff --git ` line.
 * When `stats` (the server's file list, in the same order) has one entry per block (a type change `T` entry covers two consecutive blocks), paths,
 * status and counts come from it; otherwise they are read from the block and `matched` is false.
 */
export function parseDiff(unified: string, stats?: readonly DiffFileStat[]): ParsedDiff {
  const blocks = splitBlocks(unified).map(parseBlock);
  if (stats === undefined) return { files: blocks, matched: false };
  const typeChanges = stats.filter((stat) => stat.status === TYPE_CHANGE_LETTER).length;
  if (stats.length + typeChanges !== blocks.length) return { files: blocks, matched: false };
  const files: DiffFile[] = [];
  let next = 0;
  for (const stat of stats) {
    const isTypeChange = stat.status === TYPE_CHANGE_LETTER;
    const group = blocks.slice(next, next + (isTypeChange ? TYPE_CHANGE_BLOCKS : 1));
    next += group.length;
    const file = group[0]!;
    const status = file.status === "binary" ? "binary" : (STATUS_BY_LETTER[stat.status] ?? file.status);
    files.push({
      ...file,
      oldPath: stat.oldPath ?? stat.path,
      newPath: stat.path,
      status,
      additions: stat.added,
      deletions: stat.deleted,
      hunks: group.flatMap((block) => block.hunks),
    });
  }
  return { files, matched: true };
}

/** Parses a unified diff without the server's file list; paths are best effort. */
export function parseUnifiedDiff(unified: string): DiffFile[] {
  return parseDiff(unified).files;
}
