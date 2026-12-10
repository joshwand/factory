import { mkdir, mkdtemp, readdir, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildEvidenceResults, checkArtifact, checkWalkthrough, formatEvidenceNotes, renderEvidenceMarkdown, trustedEvidenceFolder } from "./evidence.js";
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
  const base = { webPort: 4000, projectSlug: "my-proj", taskId: "TASK-14", runId: 7, verify: "ran" as const };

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
        'Failing: AC 2, DoD 3, check 1',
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
    expect(formatEvidenceNotes({ ...base, verify: "missing", results: [] })).toContain("Verify has not run");
  });

  it("says the verify report was invalid when it was", () => {
    const text = formatEvidenceNotes({ ...base, verify: "invalid", results: [] });
    expect(text).toContain("The verify report was invalid");
    expect(text).not.toContain("Verify has not run");
  });

  it("lists failing checks by position and never by their agent-chosen name", () => {
    const text = formatEvidenceNotes({
      ...base,
      results: [
        { kind: "check", number: null, name: "ok one", result: "pass" },
        { kind: "check", number: null, name: "/Users/x/secret\n# heading", result: "fail" },
      ],
    });
    expect(text).toContain("Failing: check 2");
    expect(text).not.toContain("/Users/x");
    expect(text).not.toContain("heading");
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

  it("refuses factory's reserved names, also through a symlink that points at one", async () => {
    await mkdir(join(root, "factory"));
    await writeFile(join(root, "factory", "git-log.txt"), "log");
    await writeFile(join(root, "evidence.md"), "md");
    await symlink(join(root, "factory", "git-log.txt"), join(root, "alias.txt"));
    for (const cited of ["factory/git-log.txt", "./factory/git-log.txt", "evidence.md", "sub/../evidence.md", "alias.txt"]) {
      const checked = await checkArtifact(root, cited);
      expect(checked, cited).toMatchObject({ ok: false });
      if (!checked.ok) expect(checked.reason).toContain("reserved");
    }
  });

  it("accepts a file whose name merely starts with a tilde or contains dots", async () => {
    await writeFile(join(root, "~notes.txt"), "x");
    await writeFile(join(root, "factory.log"), "x");
    expect(await checkArtifact(root, "~notes.txt")).toEqual({ ok: true, path: "~notes.txt" });
    expect(await checkArtifact(root, "factory.log")).toEqual({ ok: true, path: "factory.log" });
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
    // The run folder is checked before anything is created below it.
    expect(await readdir(join(dir, "elsewhere"))).toEqual([]);
  });
});

describe("renderEvidenceMarkdown", () => {
  it("escapes table cells and encodes link targets", () => {
    const md = renderEvidenceMarkdown({
      task: { id: "TASK-1", title: "t" },
      runId: 7,
      projectSlug: "proj",
      branch: "b",
      baseSha: "abc",
      gitLog: "",
      steps: [],
      report: undefined,
      verify: "missing",
      results: [{ kind: "ac", number: 1, name: null, text: "a | b\nc", result: "pass", artifacts: ["my dir/x y.log"], note: "n|m" }],
      capturedFiles: [],
    });
    expect(md).toContain("| AC 1: a \\| b c | pass | [my dir/x y.log](my%20dir/x%20y.log) | n\\|m |");
  });

  const render = (overrides: Record<string, unknown>) =>
    renderEvidenceMarkdown({
      task: { id: "TASK-1", title: "t" },
      runId: 7,
      projectSlug: "proj",
      branch: "b",
      baseSha: "abc",
      gitLog: "",
      steps: [],
      report: undefined,
      verify: "missing",
      results: [],
      capturedFiles: [],
      ...overrides,
    });

  it("escapes brackets in link text and encodes parentheses in link targets", () => {
    const md = render({
      results: [{ kind: "ac", number: 1, name: null, text: "t", result: "pass", artifacts: ["a]b (1).log"], note: "" }],
      capturedFiles: ["factory/x(1).txt"],
    });
    expect(md).toContain("[a\\]b (1).log](a%5Db%20%281%29.log)");
    expect(md).toContain("(factory/x%281%29.txt)");
  });

  it("keeps a check name with a newline, a path and markdown on one table row", () => {
    const md = render({
      results: [{ kind: "check", number: null, name: "/Users/x\n| [evil](http://e)", text: "n", result: "fail", artifacts: [], note: "" }],
    });
    const rows = md.split("\n").filter((l) => l.includes("/Users/x"));
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect(row).toContain("\\| \\[evil\\]");
    expect(rows.some((l) => l.startsWith("| check"))).toBe(true);
  });

  it("says the report was invalid, not that verify has not run", () => {
    expect(render({ verify: "invalid" })).toContain("The verify report was invalid");
    expect(render({ verify: "invalid" })).not.toContain("Verify has not run");
    expect(render({ verify: "missing" })).toContain("Verify has not run");
  });

  it("links the test rerun transcript and shows its command and exit code", () => {
    const md = render({
      report: {
        writeUp: "w",
        criteria: [],
        checks: [],
        testRun: { command: "pnpm -r test", exitCode: 0, transcript: "logs/tests (1).log" },
      },
    });
    expect(md).toContain("## Test rerun");
    expect(md).toContain("- Command: `pnpm -r test`");
    expect(md).toContain("- Exit code: 0");
    expect(md).toContain("[logs/tests (1).log](logs/tests%20%281%29.log)");
    expect(render({})).not.toContain("## Test rerun");
  });

  it("keeps inline code in a table cell as code, and a cell still cannot break the row", () => {
    const md = render({
      results: [
        { kind: "ac", number: 1, text: "t", result: "pass", artifacts: [], note: "saw `HELLO WORLD` and `a|b`\n| extra | cells | <b>x</b>" },
      ],
    });
    const row = md.split("\n").find((l) => l.startsWith("| AC 1") && l.includes("HELLO"))!;
    expect(row).toContain("`HELLO WORLD`");
    expect(row).not.toContain("\\`");
    expect(row).toContain("`a\\|b`");
    expect(row).toContain("\\| extra \\| cells \\| \\<b\\>x\\</b\\>");
    expect(md.split("\n").filter((l) => l.includes("HELLO WORLD"))).toHaveLength(1);
  });
});

const entry = { status: "pass" as const, method: "read" as const, proof: "", artifacts: [] as string[], note: "n" };
const reportOf = (over: Record<string, unknown>) =>
  ({ writeUp: "w", driveGuidance: { found: true, source: "CLAUDE.md" }, criteria: [], checks: [], walkthrough: [], decisions: [], ...over }) as never;

describe("buildEvidenceResults without a worktree to check hunks against", () => {
  it("drops a cited hunk and fails the pass", async () => {
    const report = reportOf({ criteria: [{ kind: "dod", number: 1, ...entry, diffHunks: [{ path: "a.md", startLine: 1, endLine: 2 }] }] });
    const [result] = await buildEvidenceResults(root, [{ kind: "dod", number: 1, text: "Docs" }], report);
    expect(result).toMatchObject({ result: "fail" });
    expect(result!.note).toContain("diff hunk a.md:1-2 dropped: there is no worktree to check it against");
  });

  it("clips a long proof excerpt to one line in the note", async () => {
    const report = reportOf({ criteria: [{ kind: "ac", number: 1, ...entry, artifacts: ["sub/a.log"], proof: `line1\n${"x".repeat(900)}` }] });
    const [result] = await buildEvidenceResults(root, [{ kind: "ac", number: 1, text: "A" }], report);
    expect(result!.result).toBe("pass");
    expect(result!.note).toMatch(/proof: "line1 x{490,500}\.\.\."/);
  });
});

describe("checkWalkthrough", () => {
  it("keeps a frame that exists and turns a missing, escaping or reserved one into Not observed", async () => {
    const report = reportOf({
      walkthrough: [
        {
          scenario: "S",
          spec: "spec",
          steps: [
            { step: "ok", frame: "sub/a.log", caption: "shown" },
            { step: "gone", frame: "sub/none.png", caption: "missing" },
            { step: "escape", frame: "../x.png", caption: "escaping" },
            { step: "reserved", frame: "evidence.md", caption: "reserved" },
            { step: "none", caption: "", notObserved: "the banner" },
          ],
        },
      ],
    });
    const [scenario] = await checkWalkthrough(root, report);
    const [ok, gone, escape, reserved, none] = scenario!.steps;
    expect(ok).toEqual({ step: "ok", caption: "shown", frame: "sub/a.log" });
    expect(gone!.notObserved).toContain("the file does not exist");
    expect(escape!.notObserved).toContain("leaves the evidence folder");
    expect(reserved!.notObserved).toContain("evidence.md");
    expect(none!.notObserved).toBe("the banner");
  });

  it("returns nothing for no report", async () => {
    expect(await checkWalkthrough(root, undefined)).toEqual([]);
  });
});

describe("check logs in results", () => {
  const checkReport = (artifact: string, status: "pass" | "fail" = "pass") =>
    reportOf({ checks: [{ name: "typecheck", ...entry, method: "test", status, artifacts: [artifact], note: "no errors" }] });

  it("reports a passing check whose only log is empty as not reported", async () => {
    await writeFile(join(root, "typecheck.log"), "");
    const [result] = await buildEvidenceResults(root, [], checkReport("typecheck.log"));
    expect(result!.result).toBe("fail");
    expect(result!.note).toContain("not reported: the log is empty and records neither the command nor its exit code");
  });

  it("passes a check whose log records the command and exit code even though the command printed nothing", async () => {
    await writeFile(join(root, "typecheck.log"), "$ tsc --noEmit\n\n[exit code: 0] [duration: 812 ms]\n");
    const [result] = await buildEvidenceResults(root, [], checkReport("typecheck.log"));
    expect(result!.result).toBe("pass");
    expect(result!.note).not.toContain("not reported");
  });

  it("leaves an empty log on a failing check as a failure with the agent's own note", async () => {
    await writeFile(join(root, "typecheck.log"), "");
    const [result] = await buildEvidenceResults(root, [], checkReport("typecheck.log", "fail"));
    expect(result!.result).toBe("fail");
    expect(result!.note).not.toContain("not reported");
  });
});
