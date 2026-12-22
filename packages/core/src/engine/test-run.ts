import { createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { buildChildEnv } from "../runner/env.js";
import type { WorktreeSnapshot } from "../guard/worktree-snapshot.js";
import { parseCheckLog } from "./check-log.js";
import { VERIFY_BLOCK } from "./constants.js";
import { BlockRun, CommandAborted, runSetupCommand } from "./prepare.js";

/** What factory saves on a `test-run` step row: its own run of verify.tests, the authority for command, exit code and transcript. */
export interface TestRunResult {
  /** The configured command as it ran. */
  command: string;
  exitCode: number;
  /** The log path relative to the round's evidence folder. */
  log: string;
  /** sha256 of the log as factory wrote it, so a later change is caught. */
  logSha256: string;
  /** The commit HEAD pointed at when the command ran. */
  head: string;
  /** sha256 of the worktree snapshot taken after the command ran: the revision the result belongs to. */
  revisionKey: string;
  startedAt: number;
  durationMs: number;
}

export interface RunConfiguredTestsInput {
  command: string;
  cwd: string;
  /** Environment the allowlist is applied to. */
  env: NodeJS.ProcessEnv;
  envAllow: readonly string[];
  /** The round's evidence folder; it must exist. */
  evidenceDir: string;
  /** Log file name inside the evidence folder. */
  logName: string;
  timeoutMs: number;
  signal?: AbortSignal;
}

/** sha256 of a string or buffer, in hex. */
export const sha256 = (content: string | Buffer): string => createHash("sha256").update(content).digest("hex");

/** The key a result is filed under: a hash of the worktree snapshot it was taken at. */
export const snapshotKey = (snapshot: WorktreeSnapshot): string => sha256(JSON.stringify(snapshot));

/** The log path as it reads in a block reason: relative to the evidence folder, never absolute. */
const shown = (logName: string): string => logName;

/**
 * Runs the configured test command once in the worktree and saves `$ command`, its output and the exit
 * code in `logName`. The caller takes the revision key afterwards (see `finishTestRun`). Throws
 * CommandAborted when the signal fires, and BlockRun when the command timed out, could not start or was
 * killed, or left a log that is missing, empty or without its header or exit footer. A nonzero exit is a
 * result, not an error: Verify decides what it means.
 */
export async function runConfiguredTests(input: RunConfiguredTestsInput): Promise<Omit<TestRunResult, "head" | "revisionKey">> {
  const logFile = path.join(input.evidenceDir, input.logName);
  await mkdir(input.evidenceDir, { recursive: true });
  const startedAt = Date.now();
  const result = await runSetupCommand(
    input.command,
    input.cwd,
    buildChildEnv(input.env, input.envAllow),
    logFile,
    input.timeoutMs,
    input.signal,
  );
  if (result.aborted) throw new CommandAborted();
  if (result.timedOut) throw new BlockRun(VERIFY_BLOCK.testRunTimedOut(input.command, input.timeoutMs, shown(input.logName)));
  if (result.exitCode === null) throw new BlockRun(VERIFY_BLOCK.testRunCouldNotStart(input.command, shown(input.logName)));
  const content = await readFile(logFile).catch(() => undefined);
  if (content === undefined) throw new BlockRun(VERIFY_BLOCK.testRunLogUnusable(input.command, shown(input.logName), "the file is missing"));
  const text = content.toString("utf8");
  if (text.trim() === "") throw new BlockRun(VERIFY_BLOCK.testRunLogUnusable(input.command, shown(input.logName), "the file is empty"));
  const record = parseCheckLog(text);
  if (record === undefined || record.exitCode === null) {
    throw new BlockRun(VERIFY_BLOCK.testRunLogUnusable(input.command, shown(input.logName), "it has no command line or exit code footer"));
  }
  if (record.exitCode !== result.exitCode) {
    throw new BlockRun(VERIFY_BLOCK.testRunLogUnusable(input.command, shown(input.logName), `its footer says exit code ${record.exitCode}, the process exited ${result.exitCode}`));
  }
  return { command: input.command, exitCode: result.exitCode, log: input.logName, logSha256: sha256(content), startedAt, durationMs: result.durationMs };
}

/** Whether a stored step output has the shape of a TestRunResult. */
export function isTestRunResult(value: unknown): value is TestRunResult {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.command === "string" &&
    typeof v.exitCode === "number" &&
    typeof v.log === "string" &&
    typeof v.logSha256 === "string" &&
    typeof v.head === "string" &&
    typeof v.revisionKey === "string"
  );
}

/**
 * The recorded results of a round, newest last, that can be reused now: same command (compared trimmed),
 * same worktree revision, and the log still has the bytes factory wrote. Returns undefined when none
 * qualifies, so a changed command, a new commit or a modified log means a new run.
 */
export async function findReusableTestRun(input: {
  results: readonly TestRunResult[];
  command: string;
  snapshot: WorktreeSnapshot;
  evidenceDir: string;
}): Promise<TestRunResult | undefined> {
  const key = snapshotKey(input.snapshot);
  for (const result of [...input.results].reverse()) {
    if (result.command.trim() !== input.command.trim()) continue;
    if (result.head !== input.snapshot.head || result.revisionKey !== key) continue;
    const content = await readFile(path.join(input.evidenceDir, result.log)).catch(() => undefined);
    if (content !== undefined && sha256(content) === result.logSha256) return result;
  }
  return undefined;
}
