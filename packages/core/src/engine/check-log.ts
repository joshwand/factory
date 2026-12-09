import { lstat, mkdir, readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { buildChildEnv } from "../runner/env.js";
import { isRelativeEvidencePath } from "./artifact-path.js";
import { CHECK_LOG_COMMAND_PREFIX, CHECK_LOG_EXIT_PREFIX, RESERVED_ARTIFACT_NOTE, SAVE_CHECK_TIMEOUT_MS } from "./constants.js";
import { isReserved } from "./evidence.js";
import { runSetupCommand } from "./prepare.js";

/** What a saved check log says about the command that produced it. */
export interface CheckLogRecord {
  command: string;
  /** Null when the command never reported one (killed, or could not start). */
  exitCode: number | null;
}

/**
 * Reads the command and exit code a log written through factory records: the first line is `$ <command>`
 * and the last non-empty line is `[exit code: N] ...`. Returns undefined for a log without both, such as
 * an empty file or one the agent wrote itself.
 */
export function parseCheckLog(content: string): CheckLogRecord | undefined {
  const lines = content.split("\n");
  const first = lines[0] ?? "";
  if (!first.startsWith(CHECK_LOG_COMMAND_PREFIX)) return undefined;
  const last = [...lines].reverse().find((l) => l.trim() !== "");
  if (last === undefined || !last.startsWith(CHECK_LOG_EXIT_PREFIX)) return undefined;
  const code = (last.slice(CHECK_LOG_EXIT_PREFIX.length).split("]")[0] ?? "").split(" ")[0] ?? "";
  const exitCode = code === "none" ? null : Number(code);
  if (exitCode !== null && !Number.isInteger(exitCode)) return undefined;
  return { command: first.slice(CHECK_LOG_COMMAND_PREFIX.length), exitCode };
}

export interface SaveCheckOptions {
  /** Where the command runs. */
  cwd: string;
  /** The evidence folder the log is written in. */
  evidenceDir: string;
  /** Environment the allowlist is applied to. Defaults to process.env. */
  env?: NodeJS.ProcessEnv;
  envAllow?: readonly string[];
  timeoutMs?: number;
  signal?: AbortSignal;
  /** When set, every log name must start with this. */
  logPrefix?: string;
  /** Refuse a log name that already exists, so saved evidence is never overwritten. */
  refuseExisting?: boolean;
}

export interface SaveCheckResult {
  exitCode: number | null;
  timedOut: boolean;
  /** The log path relative to the evidence folder. */
  log: string;
}

/** Thrown when the requested log name cannot be written. */
export class SaveCheckError extends Error {}

/** Resolves a log name to a path inside the evidence folder, or throws SaveCheckError. */
async function logTarget(evidenceDir: string, name: string, options: Pick<SaveCheckOptions, "logPrefix" | "refuseExisting">): Promise<string> {
  if (options.logPrefix && !name.startsWith(options.logPrefix)) {
    throw new SaveCheckError(`the log name must start with ${options.logPrefix}`);
  }
  if (!isRelativeEvidencePath(name)) throw new SaveCheckError("the log name must be a path relative to the evidence folder");
  const root = await realpath(evidenceDir);
  const target = path.resolve(root, name);
  if (!target.startsWith(root + path.sep)) throw new SaveCheckError("the log name leaves the evidence folder");
  if (isReserved(path.relative(root, target))) throw new SaveCheckError(RESERVED_ARTIFACT_NOTE);
  await mkdir(path.dirname(target), { recursive: true });
  if (!(await realpath(path.dirname(target))).startsWith(root)) throw new SaveCheckError("the log name leaves the evidence folder");
  const existing = await lstat(target).catch(() => undefined);
  if (existing?.isSymbolicLink()) throw new SaveCheckError("the log name is a symlink");
  if (existing && options.refuseExisting) throw new SaveCheckError("a file with that name already exists; choose another log name");
  if (existing && !existing.isFile()) throw new SaveCheckError("the log name is not a regular file");
  return target;
}

/** Runs a check command in the worktree and saves `$ command`, its output and `[exit code: N]` as a log in the evidence folder. */
export async function saveCheck(command: string, logName: string, options: SaveCheckOptions): Promise<SaveCheckResult> {
  const target = await logTarget(options.evidenceDir, logName, options);
  const env = buildChildEnv(options.env ?? process.env, options.envAllow ?? []);
  const result = await runSetupCommand(command, options.cwd, env, target, options.timeoutMs ?? SAVE_CHECK_TIMEOUT_MS, options.signal);
  return { exitCode: result.exitCode, timedOut: result.timedOut, log: path.relative(await realpath(options.evidenceDir), target) };
}

/** The record a saved log carries, or undefined when the file is missing, empty or not written through factory. */
export async function readCheckLog(file: string): Promise<CheckLogRecord | undefined> {
  const content = await readFile(file, "utf8").catch(() => undefined);
  return content === undefined ? undefined : parseCheckLog(content);
}
