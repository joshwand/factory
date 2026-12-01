export type DiffFileStatus = "added" | "deleted" | "modified" | "renamed" | "binary";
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
}

const FILE_HEADER = /^diff --git a\/(.+) b\/(.+)$/;
const HUNK_HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;
const NULL_PATH = "/dev/null";
const NO_NEWLINE_MARKER = "\\";
const RENAME_FROM = "rename from ";
const RENAME_TO = "rename to ";

/** Strips the `a/` or `b/` prefix and any trailing tab from a ---/+++ path; /dev/null stays as is. */
function headerPath(value: string): string {
  const trimmed = value.replace(/\t.*$/, "");
  return trimmed.startsWith("a/") || trimmed.startsWith("b/") ? trimmed.slice(2) : trimmed;
}

/** Parses git's unified diff output into per-file entries with hunks and line numbers. */
export function parseUnifiedDiff(unified: string): DiffFile[] {
  const files: DiffFile[] = [];
  let file: DiffFile | null = null;
  let hunk: DiffHunk | null = null;
  let oldNo = 0;
  let newNo = 0;
  let isNew = false;
  let isDeleted = false;

  for (const line of unified.split("\n")) {
    const header = FILE_HEADER.exec(line);
    if (header) {
      file = { oldPath: header[1]!, newPath: header[2]!, status: "modified", additions: 0, deletions: 0, hunks: [] };
      files.push(file);
      hunk = null;
      isNew = false;
      isDeleted = false;
      continue;
    }
    if (!file) continue;

    if (hunk === null) {
      if (line.startsWith("new file mode")) isNew = true;
      else if (line.startsWith("deleted file mode")) isDeleted = true;
      else if (line.startsWith(RENAME_FROM)) file.oldPath = line.slice(RENAME_FROM.length);
      else if (line.startsWith(RENAME_TO)) file.newPath = line.slice(RENAME_TO.length);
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
  return files;
}
