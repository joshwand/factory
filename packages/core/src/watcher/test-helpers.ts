import { execFile } from "node:child_process";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { projectConfigSchema, type ProjectConfig } from "../config/index.js";
import type { TaskSummary } from "../backlog/schemas.js";
import { backlogEnv } from "../backlog/exec.js";

const exec = promisify(execFile);

export const TEST_STATUSES = { ready: "To Do", active: "In Progress", review: "In Review", done: "Done" } as const;

export function testConfig(overrides: Record<string, unknown> = {}): ProjectConfig {
  return projectConfigSchema.parse({ statusMap: TEST_STATUSES, ...overrides });
}

export function task(id: string, fields: Partial<TaskSummary> = {}): TaskSummary {
  return {
    id,
    title: `Title ${id}`,
    status: TEST_STATUSES.ready,
    assignees: [],
    labels: [],
    dependencies: [],
    ...fields,
  };
}

/** Creates a temp git repo on branch `main` with one commit; returns its path. */
export async function makeGitRepo(prefix = "factory-watcher-"): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  const git = (...args: string[]) =>
    exec("git", ["-c", "user.email=test@example.com", "-c", "user.name=test", ...args], { cwd: dir });
  await git("init", "-q", "-b", "main");
  await git("commit", "-q", "--allow-empty", "-m", "initial");
  return dir;
}

/** Commits a CLAUDE.md that says how to drive the app, so verify finds repo guidance. */
export async function commitDriveGuidance(dir: string): Promise<void> {
  await writeFile(join(dir, "CLAUDE.md"), "Run the app with `pnpm dev` and drive it in a browser.\n");
  await gitIn(dir, "add", "CLAUDE.md");
  await gitIn(dir, "commit", "-q", "-m", "add CLAUDE.md");
}

export function gitIn(dir: string, ...args: string[]): Promise<unknown> {
  return exec("git", ["-c", "user.email=test@example.com", "-c", "user.name=test", ...args], { cwd: dir });
}

export function envFor(dir: string): NodeJS.ProcessEnv {
  return { ...process.env, ...backlogEnv(dir) };
}

export async function waitFor(check: () => boolean, timeoutMs = 20_000, intervalMs = 50): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("waitFor timed out");
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}
