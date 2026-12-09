import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { gitIn, makeGitRepo } from "../watcher/test-helpers.js";
import { git } from "../git/exec.js";
import { checkDiffHunk, HUNK_REASONS, hunkLabel, isRepoRelativePath, parseChangedRanges } from "./diff-hunks.js";

let repo: string;
let base: string;

/** A repo whose base commit has docs/old.md (5 lines), and whose head commit adds lines 6-7 to it, adds docs/new.md (3 lines) and deletes line 2 of docs/shrink.md. */
beforeEach(async () => {
  repo = await makeGitRepo("factory-hunks-");
  await mkdir(join(repo, "docs"));
  await writeFile(join(repo, "docs", "old.md"), "a\nb\nc\nd\ne\n");
  await writeFile(join(repo, "docs", "shrink.md"), "1\n2\n3\n4\n");
  await gitIn(repo, "add", "-A");
  await gitIn(repo, "commit", "-q", "-m", "base");
  base = (await git(repo, ["rev-parse", "HEAD"])).trim();
  await writeFile(join(repo, "docs", "old.md"), "a\nb\nc\nd\ne\nf\ng\n");
  await writeFile(join(repo, "docs", "new.md"), "x\ny\nz\n");
  await writeFile(join(repo, "docs", "shrink.md"), "1\n3\n4\n");
  await gitIn(repo, "add", "-A");
  await gitIn(repo, "commit", "-q", "-m", "work");
});

afterEach(() => rm(repo, { recursive: true, force: true }));

const hunk = (path: string, startLine: number, endLine: number) => ({ path, startLine, endLine });
const check = (h: ReturnType<typeof hunk>) => checkDiffHunk(repo, base, h);

describe("checkDiffHunk", () => {
  it("accepts a range that covers added lines", async () => {
    expect(await check(hunk("docs/old.md", 6, 7))).toEqual({ ok: true });
  });

  it("accepts a range that only overlaps the added lines", async () => {
    expect(await check(hunk("docs/old.md", 1, 6))).toEqual({ ok: true });
  });

  it("accepts any range inside a file the run added", async () => {
    expect(await check(hunk("docs/new.md", 2, 3))).toEqual({ ok: true });
  });

  it("accepts a range at the spot where lines were deleted", async () => {
    expect(await check(hunk("docs/shrink.md", 1, 2))).toEqual({ ok: true });
  });

  it("rejects a range that sits entirely in unchanged lines", async () => {
    expect(await check(hunk("docs/old.md", 1, 5))).toEqual({ ok: false, reason: HUNK_REASONS.notChanged });
  });

  it("rejects a range past the end of the file", async () => {
    expect(await check(hunk("docs/new.md", 10, 20))).toEqual({ ok: false, reason: HUNK_REASONS.notChanged });
  });

  it("rejects a file that does not exist at the run's commit", async () => {
    expect(await check(hunk("docs/missing.md", 1, 1))).toEqual({ ok: false, reason: HUNK_REASONS.noFile });
  });

  it("rejects a file that exists only in the worktree, not at the run's commit", async () => {
    await writeFile(join(repo, "docs", "loose.md"), "x\n");
    expect(await check(hunk("docs/loose.md", 1, 1))).toEqual({ ok: false, reason: HUNK_REASONS.noFile });
  });

  it("rejects a start line after the end line", async () => {
    expect(await check(hunk("docs/old.md", 7, 6))).toEqual({ ok: false, reason: HUNK_REASONS.badRange });
  });

  it.each(["../outside.md", "docs/../../outside.md", "/etc/passwd", "~/x", "a\\b", "C:/x", ""])("rejects the path %j as not plain", async (path) => {
    expect(await check(hunk(path, 1, 1))).toEqual({ ok: false, reason: HUNK_REASONS.badPath });
  });

  it("rejects a file the run did not change", async () => {
    await writeFile(join(repo, "same.md"), "s\n");
    await gitIn(repo, "add", "same.md");
    await gitIn(repo, "commit", "-q", "-m", "same");
    const sameBase = (await git(repo, ["rev-parse", "HEAD"])).trim();
    expect(await checkDiffHunk(repo, sameBase, hunk("same.md", 1, 1))).toEqual({ ok: false, reason: HUNK_REASONS.notChanged });
  });

  it("reports a git failure instead of throwing", async () => {
    const result = await checkDiffHunk(repo, "not-a-commit", hunk("docs/new.md", 1, 1));
    expect(result.ok).toBe(false);
    expect(result).toMatchObject({ reason: expect.stringContaining("git could not diff the file") });
  });
});

describe("parseChangedRanges", () => {
  it("reads the new-file side of each hunk header, with a count of 1 when it is left out", () => {
    const diff = "diff --git a/x b/x\n@@ -3,0 +4,2 @@\n+a\n+b\n@@ -9 +11 @@\n-c\n+d\n@@ -20,2 +22,0 @@\n-e\n-f\n";
    expect(parseChangedRanges(diff)).toEqual([
      { start: 4, count: 2 },
      { start: 11, count: 1 },
      { start: 22, count: 0 },
    ]);
  });
});

describe("isRepoRelativePath and hunkLabel", () => {
  it("accepts nested relative paths and a name that merely contains dots", () => {
    expect(isRepoRelativePath("packages/core/src/a.ts")).toBe(true);
    expect(isRepoRelativePath("docs/a..b.md")).toBe(true);
  });
  it("labels a hunk as path:start-end", () => {
    expect(hunkLabel(hunk("a/b.ts", 3, 9))).toBe("a/b.ts:3-9");
  });
});
