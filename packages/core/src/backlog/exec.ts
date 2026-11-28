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
}

/**
 * Runs `file` with an argument array (never a shell). Resolves with the exit code for
 * any non-zero exit; rejects only when the process could not be spawned.
 */
export type ExecFn = (file: string, args: readonly string[], options?: ExecOptions) => Promise<ExecResult>;

const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

export const defaultExec: ExecFn = (file, args, options) =>
  new Promise((resolve, reject) => {
    execFile(
      file,
      [...args],
      {
        cwd: options?.cwd,
        env: options?.env ? { ...process.env, ...options.env } : process.env,
        maxBuffer: MAX_OUTPUT_BYTES,
        encoding: "utf8",
      },
      (error, stdout, stderr) => {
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
