import { describe, expect, it } from "vitest";
import { parseDiff, parseUnifiedDiff, unquoteGitPath } from "./diff.js";

const MODIFIED = `diff --git a/a.txt b/a.txt
index 111..222 100644
--- a/a.txt
+++ b/a.txt
@@ -1,3 +1,3 @@
 one
-two
+TWO
 three
@@ -10,2 +10,3 @@ fn
 ten
+eleven
 twelve
\\ No newline at end of file
`;

describe("parseUnifiedDiff", () => {
  it("parses several hunks with line numbers and counts", () => {
    const [file] = parseUnifiedDiff(MODIFIED);
    expect(file).toMatchObject({ oldPath: "a.txt", newPath: "a.txt", status: "modified", additions: 2, deletions: 1 });
    expect(file!.hunks).toHaveLength(2);
    expect(file!.hunks[0]!.lines).toEqual([
      { kind: "context", text: "one", oldNo: 1, newNo: 1 },
      { kind: "del", text: "two", oldNo: 2 },
      { kind: "add", text: "TWO", newNo: 2 },
      { kind: "context", text: "three", oldNo: 3, newNo: 3 },
    ]);
    expect(file!.hunks[1]!.header).toBe("@@ -10,2 +10,3 @@ fn");
    expect(file!.hunks[1]!.lines[1]).toEqual({ kind: "add", text: "eleven", newNo: 11 });
  });

  it("keeps the no-newline marker as a meta line", () => {
    const [file] = parseUnifiedDiff(MODIFIED);
    const last = file!.hunks[1]!.lines.at(-1);
    expect(last).toEqual({ kind: "meta", text: "\\ No newline at end of file" });
  });

  it("detects new and deleted files", () => {
    const files = parseUnifiedDiff(`diff --git a/n.txt b/n.txt
new file mode 100644
index 000..111
--- /dev/null
+++ b/n.txt
@@ -0,0 +1,2 @@
+a
+b
diff --git a/d.txt b/d.txt
deleted file mode 100644
index 111..000
--- a/d.txt
+++ /dev/null
@@ -1 +0,0 @@
-gone
`);
    expect(files.map((f) => [f.newPath, f.oldPath, f.status, f.additions, f.deletions])).toEqual([
      ["n.txt", "n.txt", "added", 2, 0],
      ["d.txt", "d.txt", "deleted", 0, 1],
    ]);
  });

  it("detects renames, with and without edits", () => {
    const files = parseUnifiedDiff(`diff --git a/old.txt b/new.txt
similarity index 100%
rename from old.txt
rename to new.txt
diff --git a/x.txt b/y.txt
similarity index 80%
rename from x.txt
rename to y.txt
index 1..2 100644
--- a/x.txt
+++ b/y.txt
@@ -1 +1 @@
-a
+b
`);
    expect(files[0]).toMatchObject({ oldPath: "old.txt", newPath: "new.txt", status: "renamed", hunks: [] });
    expect(files[1]).toMatchObject({ oldPath: "x.txt", newPath: "y.txt", status: "renamed", additions: 1, deletions: 1 });
  });

  it("detects binary files", () => {
    const [file] = parseUnifiedDiff(`diff --git a/i.png b/i.png
index 1..2 100644
Binary files a/i.png and b/i.png differ
`);
    expect(file).toMatchObject({ newPath: "i.png", status: "binary", hunks: [], additions: 0 });
  });

  it("returns nothing for an empty diff", () => {
    expect(parseUnifiedDiff("")).toEqual([]);
  });
});

describe("parseDiff with the server file list", () => {
  const stat = (path: string, status: string, added = 0, deleted = 0, oldPath?: string) => ({ path, status, added, deleted, ...(oldPath ? { oldPath } : {}) });

  it("splits a quoted non-ASCII header after a binary file into its own block", () => {
    const unified = `diff --git a/i.png b/i.png
index 1..2 100644
Binary files a/i.png and b/i.png differ
diff --git "a/caf\\303\\251.txt" "b/caf\\303\\251.txt"
index 1..2 100644
--- "a/caf\\303\\251.txt"
+++ "b/caf\\303\\251.txt"
@@ -1 +1 @@
-a
+b
`;
    const { files, matched } = parseDiff(unified, [stat("i.png", "M"), stat("caf\u00e9.txt", "M", 1, 1)]);
    expect(matched).toBe(true);
    expect(files.map((f) => [f.newPath, f.status, f.additions, f.deletions])).toEqual([
      ["i.png", "binary", 0, 0],
      ["caf\u00e9.txt", "modified", 1, 1],
    ]);
    expect(files[0]!.hunks).toHaveLength(0);
    expect(files[1]!.hunks).toHaveLength(1);
  });

  it("decodes quoted paths when the list is not available", () => {
    const [file] = parseUnifiedDiff(`diff --git "a/caf\\303\\251.txt" "b/caf\\303\\251.txt"\n--- "a/caf\\303\\251.txt"\n+++ "b/caf\\303\\251.txt"\n@@ -1 +1 @@\n-a\n+b\n`);
    expect(file!.newPath).toBe("caf\u00e9.txt");
    expect(unquoteGitPath('"a\\"b\\tc"')).toBe('a"b\tc');
  });

  it("keeps a path that contains ' b/'", () => {
    const { files } = parseDiff(`diff --git a/x b/y.txt b/x b/y.txt\nindex 1..2 100644\n--- a/x b/y.txt\n+++ b/x b/y.txt\n@@ -1 +1 @@\n-a\n+b\n`, [stat("x b/y.txt", "M", 1, 1)]);
    expect(files[0]).toMatchObject({ oldPath: "x b/y.txt", newPath: "x b/y.txt" });
    expect(parseUnifiedDiff(`diff --git a/x b/y.txt b/x b/y.txt\n`)[0]!.newPath).toBe("x b/y.txt");
  });

  it("labels a deleted file in such a folder by its real path", () => {
    const { files } = parseDiff(`diff --git a/d b/e.txt b/d b/e.txt\ndeleted file mode 100644\nindex 1..0\n--- a/d b/e.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone\n`, [stat("d b/e.txt", "D", 0, 1)]);
    expect(files[0]).toMatchObject({ oldPath: "d b/e.txt", newPath: "d b/e.txt", status: "deleted", deletions: 1 });
  });

  it("uses the list's old path for renames", () => {
    const { files } = parseDiff(`diff --git a/o.txt b/n.txt\nsimilarity index 100%\nrename from o.txt\nrename to n.txt\n`, [stat("n.txt", "R", 0, 0, "o.txt")]);
    expect(files[0]).toMatchObject({ oldPath: "o.txt", newPath: "n.txt", status: "renamed" });
  });

  it("reports a mode-only change", () => {
    const { files } = parseDiff(`diff --git a/run.sh b/run.sh\nold mode 100644\nnew mode 100755\n`, [stat("run.sh", "M")]);
    expect(files[0]!.modeChange).toEqual({ from: "100644", to: "100755" });
    expect(files[0]!.hunks).toEqual([]);
  });

  it("falls back to block parsing and reports a mismatch when the counts differ", () => {
    const result = parseDiff(MODIFIED, [stat("a.txt", "M"), stat("b.txt", "M")]);
    expect(result.matched).toBe(false);
    expect(result.files).toHaveLength(1);
    expect(result.files[0]!.newPath).toBe("a.txt");
  });
});

describe("parseDiff with a type change", () => {
  // Real `git diff --cached -M` output for a file replaced by a symlink (name-status `T`).
  const TYPECHANGE = `diff --git a/f b/f
deleted file mode 100644
index 45b983b..0000000
--- a/f
+++ /dev/null
@@ -1 +0,0 @@
-hi
diff --git a/f b/f
new file mode 120000
index 0000000..1de5659
--- /dev/null
+++ b/f
@@ -0,0 +1 @@
+target
\\ No newline at end of file
`;
  it("pairs a T entry with its two blocks as one file", () => {
    const stats = [
      { path: "f", status: "T", added: 1, deleted: 1 },
      { path: "z.txt", status: "A", added: 0, deleted: 0 },
    ];
    const extra = "diff --git a/z.txt b/z.txt\nnew file mode 100644\nindex 0000000..e69de29\n";
    const { files, matched } = parseDiff(TYPECHANGE + extra, stats);
    expect(matched).toBe(true);
    expect(files.map((f) => [f.newPath, f.status, f.additions, f.deletions])).toEqual([
      ["f", "typechange", 1, 1],
      ["z.txt", "added", 0, 0],
    ]);
    expect(files[0]!.hunks).toHaveLength(2);
  });
  it("stays unmatched when the counts still disagree", () => {
    expect(parseDiff(TYPECHANGE, [{ path: "f", status: "M", added: 1, deleted: 1 }]).matched).toBe(false);
  });
});
