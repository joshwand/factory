import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

export interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export interface ExecOptions {
  cwd?: string;
  env?: Record<string, string>;
  /** Kills the child and rejects with ExecTimeoutError when it runs longer than this. */
  timeoutMs?: number;
}

/** The child ran past its timeout and was killed. */
export class ExecTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`command timed out after ${timeoutMs} ms`);
    this.name = "ExecTimeoutError";
  }
}

/** First signal on timeout; the backlog launcher forwards it to the real binary. */
const TIMEOUT_TERM_SIGNAL = "SIGTERM";
/** Sent when the child ignores the first signal for this long. */
const TIMEOUT_KILL_SIGNAL = "SIGKILL";
const TIMEOUT_KILL_GRACE_MS = 2000;

/**
 * Runs `file` with an argument array (never a shell). Resolves with the exit code for
 * any non-zero exit; rejects only when the process could not be spawned.
 */
export type ExecFn = (file: string, args: readonly string[], options?: ExecOptions) => Promise<ExecResult>;

const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

export const defaultExec: ExecFn = (file, args, options) =>
  new Promise((resolve, reject) => {
    let timedOut = false;
    let timer: NodeJS.Timeout | undefined;
    let killTimer: NodeJS.Timeout | undefined;
    const child = execFile(
      file,
      [...args],
      {
        cwd: options?.cwd,
        env: options?.env ? { ...process.env, ...options.env } : process.env,
        maxBuffer: MAX_OUTPUT_BYTES,
        encoding: "utf8",
      },
      (error, stdout, stderr) => {
        clearTimeout(timer);
        clearTimeout(killTimer);
        if (timedOut) return;
        if (!error) {
          resolve({ exitCode: 0, stdout, stderr });
          return;
        }
        const code: unknown = (error as { code?: unknown }).code;
        if (typeof code === "number") {
          resolve({ exitCode: code, stdout, stderr });
          return;
        }
        reject(error);
      },
    );
    if (options?.timeoutMs !== undefined) {
      const timeoutMs = options.timeoutMs;
      timer = setTimeout(() => {
        timedOut = true;
        child.kill(TIMEOUT_TERM_SIGNAL);
        killTimer = setTimeout(() => child.kill(TIMEOUT_KILL_SIGNAL), TIMEOUT_KILL_GRACE_MS);
        killTimer.unref();
        reject(new ExecTimeoutError(timeoutMs));
      }, timeoutMs);
    }
  });

/**
 * Finds the backlog executable once. Under asdf, `backlog` on PATH is a shim that
 * refuses to run when the cwd has no matching .tool-versions entry, so prefer the
 * binary installed next to the node that is running this process.
 */
export function resolveBacklogExecutable(
  nodeExecPath: string = process.execPath,
  exists: (path: string) => boolean = existsSync,
): string {
  const sibling = join(dirname(nodeExecPath), "backlog");
  return exists(sibling) ? sibling : "backlog";
}

/** Environment for a backlog child: project selection plus an asdf version pin. */
export function backlogEnv(projectPath: string): Record<string, string> {
  return {
    BACKLOG_CWD: projectPath,
    ASDF_NODEJS_VERSION: process.env.ASDF_NODEJS_VERSION ?? process.versions.node,
  };
}
