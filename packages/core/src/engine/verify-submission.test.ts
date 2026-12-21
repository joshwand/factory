import { mkdir, mkdtemp, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MAX_VERIFY_SUBMISSIONS } from "./constants.js";
import { sha256, type TestRunResult } from "./test-run.js";
import { formatSubmissionAnswer, shortReasons, validateVerifySubmission, type SubmissionCheck } from "./verify-submission.js";

const valid = {
  writeUp: "# Verified",
  driveGuidance: { found: true, source: "CLAUDE.md" },
  criteria: [{ kind: "ac", number: 1, status: "pass", method: "test", proof: "it works", artifacts: ["a.log"], note: "ran" }],
  checks: [],
  walkthrough: [{ scenario: "Open", spec: "loads", steps: [{ step: "Open it", frame: "shots/open.png", caption: "the page" }] }],
  decisions: [],
};
const withCriterion = (patch: Record<string, unknown>) => ({ ...valid, criteria: [{ ...valid.criteria[0], ...patch }] });
const withSteps = (steps: unknown[]) => ({ ...valid, walkthrough: [{ ...valid.walkthrough[0], steps }] });

const LOG = "test-run.log";
const LOG_TEXT = "$ pnpm test\n\u001b[31mFAIL\u001b[0m src/a.test.ts > adds numbers\nFAIL src/b.test.ts > subtracts\n";
const COMMAND = "pnpm test";

let root: string;
beforeEach(async () => {
  root = await realpath(await mkdtemp(path.join(tmpdir(), "verify-submission-")));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function saveLog(text: string): Promise<TestRunResult> {
  await writeFile(path.join(root, LOG), text);
  return { command: COMMAND, exitCode: 1, log: LOG, logSha256: sha256(text), head: "h", revisionKey: "k", startedAt: 1, durationMs: 1 };
}

const errorsOf = (check: SubmissionCheck) => (check.ok ? [] : check.errors);
const ctx = () => ({ evidenceRoot: root });

describe("validateVerifySubmission, report schema", () => {
  it("accepts a valid report", async () => {
    const check = await validateVerifySubmission(valid, ctx());
    expect(check.ok).toBe(true);
  });

  it("names the path of a step that has both frame and notObserved", async () => {
    const check = await validateVerifySubmission(withSteps([{ step: "a", caption: "c", frame: "x.png", notObserved: "y" }]), ctx());
    expect(errorsOf(check)).toEqual([
      expect.objectContaining({ path: "walkthrough[0].steps[0]", reason: expect.stringContaining("exactly one of `frame` and `notObserved`"), correctable: true }),
    ]);
    expect(errorsOf(check)[0]!.guidance).toContain("do not give both");
  });

  it("names a step that has neither", async () => {
    const check = await validateVerifySubmission(withSteps([valid.walkthrough[0]!.steps[0], { step: "b", caption: "c" }]), ctx());
    expect(errorsOf(check).map((e) => e.path)).toEqual(["walkthrough[0].steps[1]"]);
  });

  it("reports a missing caption on its own path next to the step rule", async () => {
    const check = await validateVerifySubmission(withSteps([{ step: "a", frame: "x.png", notObserved: "y" }]), ctx());
    const paths = errorsOf(check).map((e) => e.path);
    expect(paths).toContain("walkthrough[0].steps[0].caption");
    expect(paths).toContain("walkthrough[0].steps[0]");
  });

  it("asks for a qualifier on a qualified pass with none, or a blank one", async () => {
    for (const patch of [{ status: "qualified pass" }, { status: "qualified pass", qualifier: "   " }]) {
      const check = await validateVerifySubmission(withCriterion(patch), ctx());
      expect(errorsOf(check)).toEqual([expect.objectContaining({ path: "criteria[0].qualifier", guidance: expect.stringContaining("`qualifier`") })]);
    }
  });

  it("collects every error at once", async () => {
    const report = {
      ...withCriterion({ status: "qualified pass" }),
      walkthrough: [{ scenario: "Open", spec: "loads", steps: [{ step: "a", caption: "c" }, { step: "b", caption: "c", frame: "x.png", notObserved: "y" }] }],
      decisions: [{ severity: "purple", text: "t" }],
    };
    const paths = errorsOf(await validateVerifySubmission(report, ctx())).map((e) => e.path);
    expect(paths).toEqual(expect.arrayContaining(["criteria[0].qualifier", "walkthrough[0].steps[0]", "walkthrough[0].steps[1]", "decisions[0].severity"]));
  });

  it("names a missing top-level field", async () => {
    const { writeUp: _writeUp, ...rest } = valid;
    expect(errorsOf(await validateVerifySubmission(rest, ctx()))).toEqual([expect.objectContaining({ path: "writeUp", guidance: expect.stringContaining("`writeUp`") })]);
  });

  it("rejects something that is not an object", async () => {
    expect((await validateVerifySubmission("a report", ctx())).ok).toBe(false);
  });

  it("does not reject nonblocking cases: a notObserved step, a frame that is not in the folder, an artifact that does not exist", async () => {
    const report = {
      ...valid,
      criteria: [{ ...valid.criteria[0], artifacts: ["missing/file.png"] }],
      walkthrough: [{ scenario: "s", spec: "x", steps: [{ step: "a", caption: "", notObserved: "the banner" }, { step: "b", caption: "c", frame: "gone.png" }] }],
    };
    expect((await validateVerifySubmission(report, ctx())).ok).toBe(true);
  });
});

describe("validateVerifySubmission, test log rules", () => {
  const failing = { ...valid, testRun: { failures: ["src/a.test.ts > adds numbers"], excerpt: "FAIL" } };

  it("accepts failure names that appear in the ANSI-colored saved log", async () => {
    const factoryRun = await saveLog(LOG_TEXT);
    expect((await validateVerifySubmission(failing, { ...ctx(), factoryRun, command: COMMAND })).ok).toBe(true);
  });

  it("names each failure the saved log does not contain and points at the log", async () => {
    const factoryRun = await saveLog(LOG_TEXT);
    const report = { ...valid, testRun: { failures: ["src/a.test.ts > adds numbers", "src/c.test.ts > invented", "src/d.test.ts > also invented"] } };
    const check = await validateVerifySubmission(report, { ...ctx(), factoryRun, command: COMMAND });
    expect(errorsOf(check)).toEqual([
      expect.objectContaining({ path: "testRun.failures[1]", reason: expect.stringContaining("src/c.test.ts > invented"), guidance: expect.stringContaining(LOG) }),
      expect.objectContaining({ path: "testRun.failures[2]" }),
    ]);
    expect(!check.ok && check.blocks).toEqual([expect.stringContaining("do not appear in the transcript")]);
  });

  it("asks for the failing tests when the exit code is nonzero and none are listed", async () => {
    const factoryRun = await saveLog(LOG_TEXT);
    const check = await validateVerifySubmission(valid, { ...ctx(), factoryRun, command: COMMAND });
    expect(errorsOf(check)).toEqual([expect.objectContaining({ path: "testRun.failures", correctable: true })]);
  });

  it("still checks the failure names when the rest of the report is invalid", async () => {
    const factoryRun = await saveLog(LOG_TEXT);
    const report = { ...withCriterion({ status: "qualified pass" }), testRun: { failures: ["nowhere"] } };
    const paths = errorsOf(await validateVerifySubmission(report, { ...ctx(), factoryRun, command: COMMAND })).map((e) => e.path);
    expect(paths).toEqual(["criteria[0].qualifier", "testRun.failures[0]"]);
  });

  it("accepts a truthful report of a failing run", async () => {
    const factoryRun = await saveLog(LOG_TEXT);
    const report = { ...withCriterion({ status: "fail", note: "tests fail" }), testRun: { failures: ["src/a.test.ts > adds numbers", "src/b.test.ts > subtracts"] } };
    expect((await validateVerifySubmission(report, { ...ctx(), factoryRun, command: COMMAND })).ok).toBe(true);
  });

  it("marks a log that changed since factory saved it as not correctable", async () => {
    const factoryRun = await saveLog(LOG_TEXT);
    await writeFile(path.join(root, LOG), `${LOG_TEXT}tampered\n`);
    const check = await validateVerifySubmission(failing, { ...ctx(), factoryRun, command: COMMAND });
    expect(errorsOf(check)).toEqual([expect.objectContaining({ path: "testRun.transcript", correctable: false })]);
  });

  it("marks a missing, empty or reserved log as not correctable", async () => {
    const missing = { ...(await saveLog(LOG_TEXT)), log: "nope.log" };
    expect(errorsOf(await validateVerifySubmission(failing, { ...ctx(), factoryRun: missing, command: COMMAND })).map((e) => e.correctable)).toEqual([false]);
    const empty = await saveLog("");
    expect(errorsOf(await validateVerifySubmission(valid, { ...ctx(), factoryRun: empty, command: COMMAND })).every((e) => !e.correctable || e.path.startsWith("testRun.failures"))).toBe(true);
    expect(errorsOf(await validateVerifySubmission(valid, { ...ctx(), factoryRun: empty, command: COMMAND })).some((e) => !e.correctable)).toBe(true);
  });

  it("skips the log rules when the project sets no test command", async () => {
    expect((await validateVerifySubmission(valid, ctx())).ok).toBe(true);
  });

  it("changes nothing in the evidence folder", async () => {
    const factoryRun = await saveLog(LOG_TEXT);
    await mkdir(path.join(root, "shots"));
    const snapshot = async () =>
      Promise.all((await readdir(root, { recursive: true })).sort().map(async (f) => [f, (await stat(path.join(root, f))).mtimeMs] as const));
    const before = await snapshot();
    await validateVerifySubmission({ ...valid, testRun: { failures: ["x"] } }, { ...ctx(), factoryRun, command: COMMAND });
    expect(await snapshot()).toEqual(before);
  });
});

describe("guidance", () => {
  it("never advises changing a verdict, status, exit code or the test log", async () => {
    const factoryRun = await saveLog(LOG_TEXT);
    const bad = [
      withCriterion({ status: "qualified pass" }),
      withCriterion({ status: "bogus" }),
      withSteps([{ step: "a", caption: "c" }]),
      { ...valid, testRun: { failures: ["nothing"] } },
      valid,
      "not an object",
    ];
    const all: string[] = [];
    for (const candidate of bad) {
      const check = await validateVerifySubmission(candidate, { ...ctx(), factoryRun, command: COMMAND });
      all.push(...errorsOf(check).map((e) => e.guidance));
    }
    await writeFile(path.join(root, LOG), "changed");
    all.push(...errorsOf(await validateVerifySubmission(valid, { ...ctx(), factoryRun, command: COMMAND })).map((e) => e.guidance));
    expect(all.length).toBeGreaterThan(5);
    for (const text of all) {
      // Prohibitions ("do not edit the test log", "cannot be changed") are the opposite of advice.
      const advice = text.replace(/(do not|cannot|can't)[^;.]*/gi, "");
      expect(advice).not.toMatch(/\b(change|switch|mark|set|edit|alter)\b[^.;`]*\b(status|verdict|result|exit code|log)\b/i);
      expect(advice).not.toMatch(/rerun|run the command again/i);
    }
  });
});

describe("answer text", () => {
  it("is JSON with the attempt count, the remaining submissions and the errors", () => {
    const text = formatSubmissionAnswer({
      accepted: false,
      attempt: 2,
      max: MAX_VERIFY_SUBMISSIONS,
      message: "m",
      errors: [{ path: "a", reason: "r", guidance: "g" }],
    });
    expect(JSON.parse(text)).toEqual({ accepted: false, attempt: "2 of 3", remaining: 1, message: "m", errors: [{ path: "a", reason: "r", guidance: "g" }] });
  });

  it("shortens a long error list", () => {
    const errors = Array.from({ length: 8 }, (_, i) => ({ path: `p${i}`, reason: "r", guidance: "g", correctable: true }));
    expect(shortReasons(errors, 3)).toEqual(["p0: r", "p1: r", "p2: r", "and 5 more"]);
  });
});
