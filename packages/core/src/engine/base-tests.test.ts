import { describe, expect, it } from "vitest";
import { buildBaseTestsPrompt, classifyFailures, failuresMissingFrom, newFailures, renderBaseComparison } from "./base-tests.js";

const report = (results: Array<{ test: string; failsOnBase: boolean; log?: string }>) => ({
  results: results.map((r) => ({ ...r, note: "ran" })),
  summary: "done",
});

describe("classifyFailures", () => {
  it("marks a failure that also fails on base as already failing", () => {
    const entries = classifyFailures(["a > one"], report([{ test: "a > one", failsOnBase: true, log: "base-tests.log" }]));
    expect(entries).toEqual([{ test: "a > one", status: "already failing on base", note: "ran", log: "base-tests.log" }]);
    expect(newFailures(entries)).toEqual([]);
  });

  it("marks a failure that passes on base as new", () => {
    const entries = classifyFailures(["a > one", "a > two"], report([{ test: "a > one", failsOnBase: true }, { test: "a > two", failsOnBase: false }]));
    expect(entries.map((e) => e.status)).toEqual(["already failing on base", "new"]);
    expect(newFailures(entries)).toEqual(["a > two"]);
  });

  it("never treats a test the agent did not report on as already failing", () => {
    const entries = classifyFailures(["a > one"], report([]));
    expect(entries[0]!.status).toBe("not checked on base");
    expect(newFailures(entries)).toEqual(["a > one"]);
  });

  it("treats a missing report as nothing checked and drops duplicates and blanks", () => {
    const entries = classifyFailures(["x", " x ", ""], undefined);
    expect(entries.map((e) => e.test)).toEqual(["x"]);
    expect(entries[0]!.status).toBe("not checked on base");
  });
});

describe("failuresMissingFrom", () => {
  it("lists the names the transcript does not contain", () => {
    expect(failuresMissingFrom(["a > one", "b > two"], "FAIL a > one\n")).toEqual(["b > two"]);
  });

  it("finds a name that vitest colored part by part", () => {
    // The FAIL line of run 89's round-2 test log (packages/daemon), with its escape sequences.
    const log =
      "packages/daemon test: \u001b[41m\u001b[1m FAIL \u001b[22m\u001b[49m src/engine-host.test.ts\u001b[2m > \u001b[22mfactoryd run engine\u001b[2m > \u001b[22mapproves the plan when the operator moves the task to the active status by hand, then claims and implements\n";
    const name =
      "src/engine-host.test.ts > factoryd run engine > approves the plan when the operator moves the task to the active status by hand, then claims and implements";
    expect(failuresMissingFrom([name, `FAIL  ${name}`], log)).toEqual([]);
    expect(failuresMissingFrom(["src/engine-host.test.ts > factoryd run engine > invented"], log)).toEqual([
      "src/engine-host.test.ts > factoryd run engine > invented",
    ]);
  });
});

describe("renderBaseComparison", () => {
  it("renders nothing without a comparison", () => {
    expect(renderBaseComparison(undefined)).toEqual([]);
  });

  it("renders a table row per failure and escapes table characters", () => {
    const text = renderBaseComparison({
      command: "pnpm -r test",
      exitCode: 1,
      baseSha: "abc123",
      summary: "ran on base",
      entries: [{ test: "a | b", status: "new", note: "passes\non base" }],
    }).join("\n");
    expect(text).toContain("## Test failures compared with base");
    expect(text).toContain("| a \\| b | new | passes on base |");
    expect(text).toContain("abc123");
  });
});

describe("buildBaseTestsPrompt", () => {
  it("names the base commit, the command, each test and the save_check tool", () => {
    const prompt = buildBaseTestsPrompt({ testCommand: "pnpm -r test", baseSha: "abc123", failures: ["a > one"], evidenceDir: "/e", setupCommands: ["pnpm install"] });
    for (const part of ["abc123", "pnpm -r test", "- a > one", "`save_check`", "`pnpm install`"]) expect(prompt).toContain(part);
  });
});
