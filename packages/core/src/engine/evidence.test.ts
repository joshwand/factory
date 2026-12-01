import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkArtifact, formatEvidenceNotes, renderEvidenceMarkdown, trustedEvidenceFolder } from "./evidence.js";
import { BlockRun } from "./prepare.js";

let dir: string;
let root: string;

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "factory-evidence-")));
  root = join(dir, "runs", "7", "evidence");
  await mkdir(join(root, "sub"), { recursive: true });
  await writeFile(join(root, "sub", "a.log"), "a");
});

afterEach(() => rm(dir, { recursive: true, force: true }));

describe("formatEvidenceNotes", () => {
  const base = { webPort: 4000, projectSlug: "my-proj", taskId: "TASK-14", runId: 7, verifyRan: true };

  it("counts results, lists failing items by kind and number, and links to the run page", () => {
    const text = formatEvidenceNotes({
      ...base,
      results: [
        { kind: "ac", number: 1, name: null, result: "pass" },
        { kind: "ac", number: 2, name: null, result: "fail" },
        { kind: "dod", number: 3, name: null, result: "fail" },
        { kind: "check", number: null, name: "lint", result: "fail" },
      ],
    });
    expect(text).toBe(
      [
        "Evidence for run 7: 1 pass, 3 fail",
        'Failing: AC 2, DoD 3, check "lint"',
        "Run page: http://127.0.0.1:4000/p/my-proj/t/TASK-14?run=7",
      ].join("\n"),
    );
  });

  it("holds no absolute or home path", () => {
    const text = formatEvidenceNotes({ ...base, results: [{ kind: "ac", number: 1, name: null, result: "pass" }] });
    const withoutUrl = text.replace(/http:\/\/\S+/, "");
    expect(withoutUrl).not.toMatch(/\/Users\/|~\/|\/home\/|\/var\/|\/tmp\//);
    expect(text).not.toContain("Failing:");
  });

  it("says verify has not run when there was no report", () => {
    expect(formatEvidenceNotes({ ...base, verifyRan: false, results: [] })).toContain("Verify has not run");
  });
});

describe("checkArtifact", () => {
  it("accepts a regular file inside the folder and normalises the path", async () => {
    expect(await checkArtifact(root, "sub/../sub/a.log")).toEqual({ ok: true, path: "sub/a.log" });
  });

  it.each([
    ["an absolute path", "/etc/passwd", "not relative"],
    ["a home path", "~/x", "not relative"],
    ["a backslash path", "sub\\a.log", "not relative"],
    ["a NUL path", "sub/a\0.log", "not relative"],
    ["a path out of the folder", "../evidence-other/x", "leaves the evidence folder"],
    ["the folder itself", ".", "leaves the evidence folder"],
    ["a missing file", "sub/missing.log", "does not exist"],
    ["a directory", "sub", "not a regular file"],
  ])("refuses %s", async (_label, cited, reason) => {
    const checked = await checkArtifact(root, cited);
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.reason).toContain(reason);
  });

  it("refuses a symlink that points outside the folder", async () => {
    await writeFile(join(dir, "outside.txt"), "x");
    await symlink(join(dir, "outside.txt"), join(root, "out.txt"));
    const checked = await checkArtifact(root, "out.txt");
    expect(checked).toMatchObject({ ok: false });
  });
});

describe("trustedEvidenceFolder", () => {
  it("creates the folder and returns its real path", async () => {
    expect(await trustedEvidenceFolder(dir, 8)).toBe(join(dir, "runs", "8", "evidence"));
  });

  it("refuses a symlinked evidence folder and a symlinked run folder", async () => {
    await mkdir(join(dir, "elsewhere"));
    await mkdir(join(dir, "runs", "9"), { recursive: true });
    await symlink(join(dir, "elsewhere"), join(dir, "runs", "9", "evidence"));
    await expect(trustedEvidenceFolder(dir, 9)).rejects.toThrow(BlockRun);
    await symlink(join(dir, "elsewhere"), join(dir, "runs", "10"));
    await expect(trustedEvidenceFolder(dir, 10)).rejects.toThrow(BlockRun);
  });
});

describe("renderEvidenceMarkdown", () => {
  it("escapes table cells and encodes link targets", () => {
    const md = renderEvidenceMarkdown({
      task: { id: "TASK-1", title: "t" },
      branch: "b",
      baseSha: "abc",
      gitLog: "",
      steps: [],
      report: undefined,
      results: [{ kind: "ac", number: 1, name: null, text: "a | b\nc", result: "pass", artifacts: ["my dir/x y.log"], note: "n|m" }],
      capturedFiles: [],
    });
    expect(md).toContain("| AC 1: a \\| b c | pass | [my dir/x y.log](my%20dir/x%20y.log) | n\\|m |");
  });
});
