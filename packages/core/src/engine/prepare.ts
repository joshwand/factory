import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { cp, mkdir, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { once } from "node:events";
import { buildChildEnv } from "../runner/env.js";
import { EVIDENCE_DIR, FIRST_ROUND, PREPARE_DIR, roundFolderName, RUNS_DIR, SETUP_COMMAND_TIMEOUT_MS, SETUP_KILL_GRACE_MS, prepareLogName } from "./constants.js";

/** Thrown for a problem that must block the run; the message goes on the task. */
export class BlockRun extends Error {}

/** Thrown when a setup or test command was stopped because its abort signal fired. */
export class CommandAborted extends Error {
  constructor() {
    super("command aborted");
    this.name = "CommandAborted";
  }
}

export interface PrepareOptions {
  mainCheckout: string;
  worktreePath: string;
  factoryHome: string;
  runId: number;
  copyFiles: readonly string[];
  setup: readonly string[];
  /** Extra environment variable names passed to setup commands (worktree.envAllow). */
  envAllow: readonly string[];
  /** Environment the allowlist is applied to. Defaults to process.env. */
  env?: NodeJS.ProcessEnv;
  commandTimeoutMs?: number;
  /** Stops the running setup command (its whole process group) and ends the preparation with CommandAborted. */
  signal?: AbortSignal;
  /** Where the setup logs go; defaults to the run's prepare folder. */
  outputDir?: string;
  /** Name of the log of the setup command at this index; defaults to prepareLogName. */
  logName?: (index: number) => string;
}

export interface SetupCommandResult {
  command: string;
  exitCode: number | null;
  durationMs: number;
  logFile: string;
}

export interface PrepareResult {
  copied: string[];
  commands: SetupCommandResult[];
}

/** Directory holding the recorded output of a run's prepare step. */
export const prepareOutputDir = (factoryHome: string, runId: number): string =>
  path.join(factoryHome, RUNS_DIR, String(runId), PREPARE_DIR);

/**
 * Directory where a round's agents save the output of their checks; the web app lists it as evidence.
 * Round 1 uses the run's evidence folder itself, later rounds a `round-<n>` folder inside it.
 */
export const evidenceOutputDir = (factoryHome: string, runId: number, round: number = FIRST_ROUND): string => {
  const root = path.join(factoryHome, RUNS_DIR, String(runId), EVIDENCE_DIR);
  return round === FIRST_ROUND ? root : path.join(root, roundFolderName(round));
};

function isInside(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** Copies each configured file from the main checkout to the same relative path in the worktree. */
async function copyConfiguredFiles(mainCheckout: string, worktreePath: string, entries: readonly string[]): Promise<string[]> {
  const mainReal = await realpath(mainCheckout);
  const copied: string[] = [];
  for (const entry of entries) {
    const source = path.resolve(mainCheckout, entry);
    if (path.isAbsolute(entry) || !isInside(path.resolve(mainCheckout), source)) {
      throw new BlockRun(`worktree.copyFiles entry "${entry}" resolves outside the checkout`);
    }
    let sourceReal: string;
    try {
      sourceReal = await realpath(source);
      await stat(sourceReal);
    } catch {
      throw new BlockRun(`worktree.copyFiles entry "${entry}" does not exist in the main checkout`);
    }
    if (!isInside(mainReal, sourceReal)) {
      throw new BlockRun(`worktree.copyFiles entry "${entry}" resolves outside the checkout`);
    }
    const relative = path.relative(path.resolve(mainCheckout), source);
    const destination = path.join(worktreePath, relative);
    await mkdir(path.dirname(destination), { recursive: true });
    await cp(sourceReal, destination, { recursive: true, force: true });
    copied.push(relative);
  }
  return copied;
}

/**
 * Runs one shell command in cwd, writing header, output and footer to logFile. When `signal` fires
 * the command's process group is killed and the result has `aborted` set.
 */
export async function runSetupCommand(
  command: string,
  cwd: string,
  env: Record<string, string>,
  logFile: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ exitCode: number | null; timedOut: boolean; aborted: boolean; durationMs: number }> {
  const log = createWriteStream(logFile);
  log.write(`$ ${command}\n`);
  const started = Date.now();
  const child = spawn(command, { shell: true, cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });

  let timedOut = false;
  const killGroup = () => {
    try {
      if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
    } catch {
      // The group is already gone.
    }
  };
  const timer = setTimeout(() => {
    timedOut = true;
    killGroup();
  }, timeoutMs);
  let aborted = false;
  const onAbort = () => {
    aborted = true;
    killGroup();
  };
  if (signal?.aborted) onAbort();
  else signal?.addEventListener("abort", onAbort, { once: true });

  const exitCode = await new Promise<number | null>((resolve) => {
    child.once("error", () => resolve(null));
    child.once("close", (code) => resolve(code));
    // A killed shell can leave grandchildren holding the pipes open; stop waiting shortly after the kill.
    child.once("exit", (code) => {
      setTimeout(() => resolve(code), timedOut || aborted ? SETUP_KILL_GRACE_MS : 0).unref();
    });
  });
  clearTimeout(timer);
  signal?.removeEventListener("abort", onAbort);
  const durationMs = Date.now() - started;
  log.write(`\n[exit code: ${exitCode === null ? "none" : exitCode}${timedOut ? " (timed out)" : ""}${aborted ? " (aborted)" : ""}] [duration: ${durationMs} ms]\n`);
  log.end();
  await once(log, "finish");
  return { exitCode, timedOut, aborted, durationMs };
}

/**
 * Copies configured files then runs the setup commands sequentially in the worktree. Output
 * of each command goes under `<home>/runs/<run id>/prepare/`. Throws BlockRun on a missing
 * file, a non-zero exit or a timeout, and CommandAborted when the signal fires.
 */
export async function prepareWorktree(options: PrepareOptions): Promise<PrepareResult> {
  const copied = await copyConfiguredFiles(options.mainCheckout, options.worktreePath, options.copyFiles);
  const outDir = options.outputDir ?? prepareOutputDir(options.factoryHome, options.runId);
  await mkdir(outDir, { recursive: true });
  const env = buildChildEnv(options.env ?? process.env, options.envAllow);
  const timeoutMs = options.commandTimeoutMs ?? SETUP_COMMAND_TIMEOUT_MS;
  const commands: SetupCommandResult[] = [];
  for (const [index, command] of options.setup.entries()) {
    const logFile = path.join(outDir, (options.logName ?? prepareLogName)(index));
    const result = await runSetupCommand(command, options.worktreePath, env, logFile, timeoutMs, options.signal);
    if (result.aborted) throw new CommandAborted();
    // Block reasons end up in task comments, which never carry absolute or home paths.
    const shownLog = path.relative(options.factoryHome, logFile);
    commands.push({ command, exitCode: result.exitCode, durationMs: result.durationMs, logFile });
    if (result.timedOut) {
      throw new BlockRun(`setup command "${command}" timed out after ${timeoutMs} ms (output: ${shownLog} under the factory home)`);
    }
    if (result.exitCode !== 0) {
      throw new BlockRun(`setup command "${command}" exited with code ${result.exitCode ?? "none"} (output: ${shownLog} under the factory home)`);
    }
  }
  return { copied, commands };
}
