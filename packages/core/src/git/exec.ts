import { execFile } from "node:child_process";
import { realpath } from "node:fs/promises";

const GIT_MAX_BUFFER_BYTES = 256 * 1024 * 1024;

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

/** Runs git with an argument array (never a shell). Resolves with the exit code instead of throwing on non-zero. */
export function gitRaw(cwd: string, args: string[]): Promise<GitResult> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      args,
      { cwd, maxBuffer: GIT_MAX_BUFFER_BYTES, encoding: "utf8" },
      (error, stdout, stderr) => {
        if (!error) return resolve({ code: 0, stdout, stderr });
        const code = (error as NodeJS.ErrnoException).code;
        if (typeof code === "number") return resolve({ code, stdout, stderr });
        reject(error);
      },
    );
  });
}

export class GitError extends Error {
  constructor(
    readonly args: string[],
    readonly result: GitResult,
  ) {
    super(`git ${args.join(" ")} failed (${result.code}): ${result.stderr.trim() || result.stdout.trim()}`);
    this.name = "GitError";
  }
}

/** Runs git and throws GitError on a non-zero exit. Returns stdout. */
export async function git(cwd: string, args: string[]): Promise<string> {
  const result = await gitRaw(cwd, args);
  if (result.code !== 0) throw new GitError(args, result);
  return result.stdout;
}

/** Mutex key for a project's main checkout: its canonical absolute path. */
export function checkoutKey(mainCheckout: string): Promise<string> {
  return realpath(mainCheckout);
}
