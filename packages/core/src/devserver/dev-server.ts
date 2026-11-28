import { spawn } from "node:child_process";
import { closeSync, mkdirSync, openSync } from "node:fs";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { substitutePort } from "../config/schema.js";
import { DevServerEarlyExitError, DevServerTimeoutError } from "./errors.js";
import { allocateFreePort } from "./port.js";

/** Any HTTP status below this value means the server is answering. */
export const READY_STATUS_BELOW = 500;
export const DEFAULT_READY_TIMEOUT_MS = 60_000;
export const DEFAULT_POLL_INTERVAL_MS = 250;
/** Time between SIGTERM and SIGKILL when stopping the process group. */
export const STOP_GRACE_MS = 5_000;
const STOP_POLL_MS = 50;
const REQUEST_TIMEOUT_MS = 2_000;

export interface DevServerOptions {
  /** Start command template; `{port}` is replaced with the allocated port. */
  start: string;
  /** Readiness URL template; `{port}` is replaced with the allocated port. */
  url: string;
  cwd: string;
  env: NodeJS.ProcessEnv;
  /** File receiving the server's stdout and stderr (appended). */
  logPath: string;
  readyTimeoutMs?: number;
  pollIntervalMs?: number;
  stopGraceMs?: number;
}

export interface DevServerHandle {
  port: number;
  url: string;
  pid: number;
  /** Stops the whole process group. Safe to call repeatedly. */
  stop(): Promise<void>;
}

function groupExists(pgid: number): boolean {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch {
    return false;
  }
}

async function isReady(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    await res.body?.cancel();
    return res.status < READY_STATUS_BELOW;
  } catch {
    return false;
  }
}

/**
 * Starts the project's dev server from `cwd` on a freshly allocated port and
 * resolves once the URL answers. Rejects with DevServerEarlyExitError if the
 * process exits first, or DevServerTimeoutError if the URL never answers; in
 * both cases the process group has been stopped before the rejection.
 */
export async function startDevServer(opts: DevServerOptions): Promise<DevServerHandle> {
  const port = await allocateFreePort();
  const url = substitutePort(opts.url, port);
  const command = substitutePort(opts.start, port);
  const readyTimeoutMs = opts.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS;
  const pollIntervalMs = opts.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
  const graceMs = opts.stopGraceMs ?? STOP_GRACE_MS;

  mkdirSync(dirname(opts.logPath), { recursive: true });
  const logFd = openSync(opts.logPath, "a");
  let child;
  try {
    child = spawn(command, {
      cwd: opts.cwd,
      env: opts.env,
      shell: true,
      detached: true,
      stdio: ["ignore", logFd, logFd],
    });
  } finally {
    closeSync(logFd);
  }

  let exited = false;
  let exitCode: number | null = null;
  let exitSignal: NodeJS.Signals | null = null;
  const exitPromise = new Promise<void>((resolve) => {
    child.once("exit", (code, signal) => {
      exited = true;
      exitCode = code;
      exitSignal = signal;
      resolve();
    });
    child.once("error", () => {
      exited = true;
      resolve();
    });
  });

  const pid = child.pid;
  if (pid === undefined) {
    await exitPromise;
    throw new DevServerEarlyExitError(exitCode, exitSignal, opts.logPath);
  }

  let stopping: Promise<void> | undefined;
  const stop = (): Promise<void> => {
    stopping ??= (async () => {
      // SIGTERM goes out only while the leader is unreaped: once reaped its
      // pid could be reused by a stranger.
      if (!exited) {
        try {
          process.kill(-pid, "SIGTERM");
        } catch {
          /* group already gone */
        }
      }
      // While any member remains, the pgid cannot be reassigned, so probing
      // and killing leftovers after the leader exits cannot hit a stranger.
      const deadline = Date.now() + graceMs;
      while (groupExists(pid) && Date.now() < deadline) await sleep(STOP_POLL_MS);
      if (groupExists(pid)) {
        try {
          process.kill(-pid, "SIGKILL");
        } catch {
          /* group already gone */
        }
        while (groupExists(pid)) await sleep(STOP_POLL_MS);
      }
      await exitPromise;
    })();
    return stopping;
  };

  const deadline = Date.now() + readyTimeoutMs;
  try {
    for (;;) {
      if (exited) throw new DevServerEarlyExitError(exitCode, exitSignal, opts.logPath);
      if (await isReady(url)) {
        if (exited) throw new DevServerEarlyExitError(exitCode, exitSignal, opts.logPath);
        return { port, url, pid, stop };
      }
      if (Date.now() >= deadline) throw new DevServerTimeoutError(url, readyTimeoutMs);
      await Promise.race([sleep(pollIntervalMs), exitPromise]);
    }
  } catch (err) {
    await stop();
    throw err;
  }
}
