import { describe, expect, it } from "vitest";
import { parseUnifiedDiff } from "./diff.js";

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
