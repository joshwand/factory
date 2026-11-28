import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export const DIRTY_MARKER = "-dirty";
export const UNKNOWN_VERSION = "unknown";

function findRepoRoot(start: string): string | undefined {
  let dir = start;
  for (;;) {
    if (existsSync(path.join(dir, ".git"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

/**
 * Resolved at daemon start (not build time): the short git sha of the factory
 * repository containing this module, plus "-dirty" when tracked files have
 * uncommitted changes. "unknown" when the module is not inside a git checkout.
 */
export async function resolveVersion(
  repoDir: string | undefined = findRepoRoot(path.dirname(fileURLToPath(import.meta.url))),
): Promise<string> {
  if (!repoDir) return UNKNOWN_VERSION;
  try {
    const sha = (await execFileAsync("git", ["rev-parse", "--short", "HEAD"], { cwd: repoDir })).stdout.trim();
    const status = (
      await execFileAsync("git", ["status", "--porcelain", "--untracked-files=no"], { cwd: repoDir })
    ).stdout.trim();
    return status === "" ? sha : `${sha}${DIRTY_MARKER}`;
  } catch {
    return UNKNOWN_VERSION;
  }
}
