import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { WorktreeSnapshot } from "../guard/worktree-snapshot.js";
import { saveCheck, SaveCheckError } from "./check-log.js";
import { testRunLogName } from "./constants.js";
import { BlockRun, CommandAborted } from "./prepare.js";
import { findReusableTestRun, runConfiguredTests, sha256, snapshotKey, type TestRunResult } from "./test-run.js";

let dir: string;
let work: string;
let evidence: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "factory-test-run-"));
  work = join(dir, "work");
  evidence = join(dir, "evidence");
  await mkdir(work, { recursive: true });
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const NODE = JSON.stringify(process.execPath);
const run = (command: string, over: Partial<Parameters<typeof runConfiguredTests>[0]> = {}) =>
  runConfiguredTests({ command, cwd: work, env: process.env, envAllow: [], evidenceDir: evidence, logName: "test-run.log", timeoutMs: 20_000, ...over });

describe("runConfiguredTests", () => {
  it("saves the command, the output and the exit code, and reports the hash of the log", async () => {
    const result = await run(`${NODE} -e "console.log('hello'); process.exit(3)"`);
    expect(result).toMatchObject({ exitCode: 3, log: "test-run.log", command: `${NODE} -e "console.log('hello'); process.exit(3)"` });
    const text = await readFile(join(evidence, "test-run.log"), "utf8");
    expect(text.startsWith(`$ ${result.command}\nhello\n`)).toBe(true);
    expect(text).toContain("[exit code: 3]");
    expect(result.logSha256).toBe(sha256(text));
  });

  it("runs in the given directory with only the allowed environment", async () => {
    await run(`pwd; echo "secret=$FACTORY_TEST_SECRET allowed=$FACTORY_TEST_ALLOWED"`, {
      env: { ...process.env, FACTORY_TEST_SECRET: "s3", FACTORY_TEST_ALLOWED: "ok" },
      envAllow: ["FACTORY_TEST_ALLOWED"],
    });
    const text = await readFile(join(evidence, "test-run.log"), "utf8");
    expect(text).toContain("secret= allowed=ok");
    expect(text).toMatch(/work\n/);
  });

  it("throws CommandAborted when the signal fires and kills the command", async () => {
    const controller = new AbortController();
    const running = run(`${NODE} -e "setTimeout(() => {}, 60000)"`, { signal: controller.signal });
    setTimeout(() => controller.abort(), 200);
    await expect(running).rejects.toBeInstanceOf(CommandAborted);
  });

  it("blocks with the command and the log name when the command times out", async () => {
    const error = await run(`${NODE} -e "setTimeout(() => {}, 60000)"`, { timeoutMs: 200 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BlockRun);
    expect((error as Error).message).toMatch(/timed out after 200 ms \(log: test-run\.log/);
  });

  it("blocks when the command is killed before it exits", async () => {
    await expect(run("kill -9 $$")).rejects.toThrow(/did not start or was killed/);
  });

  it("blocks when the log is deleted or has lost its header", async () => {
    await expect(run(`rm -f ${JSON.stringify(join(evidence, "test-run.log"))}`)).rejects.toThrow(/the file is missing/);
    await expect(run(`: > ${JSON.stringify(join(evidence, "test-run.log"))}`)).rejects.toThrow(/no command line or exit code footer/);
  });
});

describe("findReusableTestRun", () => {
  const snapshot = (over: Partial<WorktreeSnapshot> = {}): WorktreeSnapshot => ({
    head: "aaa",
    symbolicRef: "refs/heads/x",
    entries: {},
    flagged: {},
    excludeHash: "e",
    hooksHash: "h",
    ...over,
  });
  const recorded = async (command: string, snap: WorktreeSnapshot, logName = "test-run.log"): Promise<TestRunResult> => {
    await mkdir(evidence, { recursive: true });
    await writeFile(join(evidence, logName), `$ ${command}\nok\n\n[exit code: 0]\n`);
    const text = await readFile(join(evidence, logName));
    return { command, exitCode: 0, log: logName, logSha256: sha256(text), head: snap.head, revisionKey: snapshotKey(snap), startedAt: 1, durationMs: 1 };
  };

  it("returns the result for the same command, revision and log bytes, comparing the command trimmed", async () => {
    const result = await recorded("pnpm -r test", snapshot());
    expect(await findReusableTestRun({ results: [result], command: "  pnpm -r test \n", snapshot: snapshot(), evidenceDir: evidence })).toEqual(result);
  });

  it.each([
    ["the command changed", "pnpm test", snapshot()],
    ["HEAD moved", "pnpm -r test", snapshot({ head: "bbb" })],
    ["the worktree content changed", "pnpm -r test", snapshot({ entries: { "a.ts": "M abc" } })],
  ])("returns nothing when %s", async (_label, command, current) => {
    const result = await recorded("pnpm -r test", snapshot());
    expect(await findReusableTestRun({ results: [result], command, snapshot: current, evidenceDir: evidence })).toBeUndefined();
  });

  it("returns nothing when the log was edited or is gone", async () => {
    const result = await recorded("pnpm -r test", snapshot());
    await writeFile(join(evidence, "test-run.log"), "edited\n");
    expect(await findReusableTestRun({ results: [result], command: "pnpm -r test", snapshot: snapshot(), evidenceDir: evidence })).toBeUndefined();
    await rm(join(evidence, "test-run.log"));
    expect(await findReusableTestRun({ results: [result], command: "pnpm -r test", snapshot: snapshot(), evidenceDir: evidence })).toBeUndefined();
  });
});

describe("test run log names", () => {
  it("names the first log test-run.log and later ones test-run-<n>.log", () => {
    expect([1, 2, 3].map(testRunLogName)).toEqual(["test-run.log", "test-run-2.log", "test-run-3.log"]);
  });

  it("is refused by save_check once it exists", async () => {
    await run("true");
    await expect(saveCheck("echo hi", "test-run.log", { cwd: work, evidenceDir: evidence, refuseExisting: true })).rejects.toBeInstanceOf(SaveCheckError);
  });
});
