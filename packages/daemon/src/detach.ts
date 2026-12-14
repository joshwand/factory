import { type ChildProcess, type SpawnOptions, spawn } from "node:child_process";
import { mkdir, open, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { baseUrl } from "./http/auth.js";
import { type InstanceInfo, InstanceAlreadyRunningError, isLiveInstance, readInstance } from "./instance.js";
import { LOG_DIRNAME, logFilePath } from "./logger.js";

export const START_COMMAND_NAME = "start";
export const DETACH_FLAG = "detach";
/** Stdout and stderr of a detached factoryd (crashes, warnings); log lines go to factoryd.log only. */
export const DETACHED_OUT_FILENAME = "factoryd.out";
/** Set in a detached factoryd's environment so it does not also write its log lines to stdout. */
export const DETACHED_ENV_VAR = "FACTORY_DETACHED";
export const DETACHED_ENV_VALUE = "1";
/** How long `start --detach` waits for the new factoryd to answer on its port. */
export const DEFAULT_DETACH_STARTUP_TIMEOUT_MS = 60_000;
const DEFAULT_DETACH_POLL_MS = 200;
/** An authenticated route that answers 200 once the HTTP server is up. */
export const READY_CHECK_PATH = "/api/projects";
/** Longest a single readiness request may take before it counts as not ready. */
export const READY_CHECK_REQUEST_TIMEOUT_MS = 2_000;
const TAIL_LINES = 20;

export class DetachError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DetachError";
  }
}

export interface DetachResult {
  pid: number;
  version: string;
  port: number;
}

export type SpawnFn = (command: string, args: string[], options: SpawnOptions) => ChildProcess;

export interface DetachOptions {
  home: string;
  /** CLI entry script the child runs with `start`; defaults to the cli.js next to this module. */
  cliPath?: string;
  /** Node binary; defaults to process.execPath. */
  execPath?: string;
  /** Node flags placed before the script; defaults to none. */
  execArgv?: string[];
  /** Base environment for the child; defaults to process.env. */
  env?: NodeJS.ProcessEnv;
  startupTimeoutMs?: number;
  pollMs?: number;
  spawnFn?: SpawnFn;
  fetchFn?: typeof fetch;
  isLive?: (info: InstanceInfo) => Promise<boolean>;
}

/** The CLI entry of this build: `cli.js` beside this module (in `dist/` once built). */
export function defaultCliPath(): string {
  return fileURLToPath(new URL("./cli.js", import.meta.url));
}

export function detachedOutPath(home: string): string {
  return path.join(home, LOG_DIRNAME, DETACHED_OUT_FILENAME);
}

/**
 * Reads and removes the detached marker from env (normally process.env), so processes the
 * daemon spawns later do not inherit it. Returns true when this process was started detached:
 * it then writes log lines to factoryd.log only, not also to stdout.
 */
export function takeDetachedMarker(env: NodeJS.ProcessEnv): boolean {
  const detached = env[DETACHED_ENV_VAR] === DETACHED_ENV_VALUE;
  delete env[DETACHED_ENV_VAR];
  return detached;
}

/**
 * The child's environment: the caller's, plus FACTORY_HOME, the detached marker and
 * ASDF_NODEJS_VERSION (the running node version when unset), which the backlog CLI
 * needs when it starts from a folder without `.tool-versions`.
 */
export function detachedEnv(env: NodeJS.ProcessEnv, home: string): NodeJS.ProcessEnv {
  return {
    ...env,
    FACTORY_HOME: home,
    [DETACHED_ENV_VAR]: DETACHED_ENV_VALUE,
    ASDF_NODEJS_VERSION: env.ASDF_NODEJS_VERSION ?? process.versions.node,
  };
}

/**
 * Spawns `node cli.js <args>` as a detached child (own session, stdin ignored, stdout and
 * stderr appended to logs/factoryd.out) with the detached environment. The caller gets the
 * child to watch its exit; the child is unref'd so it outlives this process.
 */
export async function spawnDetachedCli(
  options: Pick<DetachOptions, "home" | "cliPath" | "execPath" | "execArgv" | "env" | "spawnFn"> & { args: string[] },
): Promise<ChildProcess> {
  const { home } = options;
  const outPath = detachedOutPath(home);
  await mkdir(path.dirname(outPath), { recursive: true });
  const out = await open(outPath, "a");
  try {
    const child = (options.spawnFn ?? spawn)(
      options.execPath ?? process.execPath,
      [...(options.execArgv ?? []), options.cliPath ?? defaultCliPath(), ...options.args],
      { detached: true, stdio: ["ignore", out.fd, out.fd], env: detachedEnv(options.env ?? process.env, home) },
    );
    child.unref();
    return child;
  } finally {
    await out.close();
  }
}

async function tailOf(file: string, lines: number): Promise<string | undefined> {
  try {
    const text = (await readFile(file, "utf8")).trimEnd();
    if (text === "") return undefined;
    return text.split("\n").slice(-lines).join("\n");
  } catch {
    return undefined;
  }
}

/** The last lines of the out file and factoryd.log, for a failed start. */
export async function startupOutput(home: string): Promise<string> {
  const parts: string[] = [];
  for (const file of [detachedOutPath(home), logFilePath(home)]) {
    const tail = await tailOf(file, TAIL_LINES);
    if (tail !== undefined) parts.push(`--- last lines of ${file} ---\n${tail}`);
  }
  return parts.length > 0 ? parts.join("\n") : "(no output in the logs folder)";
}

async function answersReadyCheck(
  info: InstanceInfo & { port: number; token: string },
  fetchFn: typeof fetch,
  timeoutMs: number,
): Promise<boolean> {
  try {
    const response = await fetchFn(`${baseUrl(info.port)}${READY_CHECK_PATH}`, {
      headers: { Authorization: `Bearer ${info.token}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    await response.body?.cancel();
    return response.status === 200;
  } catch {
    return false;
  }
}

function describeExit(code: number | null, signal: NodeJS.Signals | null): string {
  return signal !== null ? `killed by ${signal}` : `exit code ${code}`;
}

/**
 * `factory start --detach`: starts factoryd as a detached child (own session, stdin
 * ignored, stdout and stderr appended to logs/factoryd.out) and returns once factoryd.json
 * names the child with a port and the API answers an authenticated request. Throws
 * InstanceAlreadyRunningError when a live factoryd holds the home, and DetachError when
 * the child exits first or the startup timeout passes (the child is then sent SIGTERM).
 */
export async function startDetached(options: DetachOptions): Promise<DetachResult> {
  const { home } = options;
  const isLive = options.isLive ?? isLiveInstance;
  const existing = await readInstance(home);
  if (existing && (await isLive(existing))) throw new InstanceAlreadyRunningError(existing);

  const outPath = detachedOutPath(home);
  await mkdir(path.dirname(outPath), { recursive: true });
  const out = await open(outPath, "a");
  let child: ChildProcess;
  try {
    child = (options.spawnFn ?? spawn)(
      options.execPath ?? process.execPath,
      [...(options.execArgv ?? []), options.cliPath ?? defaultCliPath(), START_COMMAND_NAME],
      {
        detached: true,
        stdio: ["ignore", out.fd, out.fd],
        env: detachedEnv(options.env ?? process.env, home),
      },
    );
  } finally {
    await out.close();
  }

  let exited: string | undefined;
  child.once("exit", (code, signal) => {
    exited = describeExit(code, signal);
  });
  child.once("error", (err) => {
    exited = `could not start: ${err.message}`;
  });
  child.unref();

  const fetchFn = options.fetchFn ?? fetch;
  const pollMs = options.pollMs ?? DEFAULT_DETACH_POLL_MS;
  const timeoutMs = options.startupTimeoutMs ?? DEFAULT_DETACH_STARTUP_TIMEOUT_MS;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (exited !== undefined) {
      throw new DetachError(`factoryd exited before it was ready (${exited})\n${await startupOutput(home)}`);
    }
    const info = await readInstance(home);
    if (info && info.pid === child.pid && info.port !== undefined && info.token !== undefined) {
      const ready = { ...info, port: info.port, token: info.token };
      const requestTimeoutMs = Math.max(1, Math.min(READY_CHECK_REQUEST_TIMEOUT_MS, deadline - Date.now()));
      if (await answersReadyCheck(ready, fetchFn, requestTimeoutMs)) return { pid: info.pid, version: info.version, port: info.port };
    }
    if (Date.now() >= deadline) {
      if (exited === undefined) child.kill("SIGTERM");
      throw new DetachError(
        `factoryd (pid ${child.pid}) did not answer on its port within ${timeoutMs / 1000} s; sent it SIGTERM\n${await startupOutput(home)}`,
      );
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
}
