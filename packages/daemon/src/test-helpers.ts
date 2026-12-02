import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { type DetachResult, startDetached } from "./detach.js";
import { isPidAlive } from "./process-info.js";

const IDLE_SCRIPT = "setInterval(() => {}, 1000)";
const spawned = new Set<ChildProcess>();

/**
 * Spawns an idle node process whose command line ends with the given marker
 * arguments (node ignores them), so `ps` shows them. Only these children are ever
 * signalled by tests.
 */
export async function spawnIdle(...markerArgs: string[]): Promise<ChildProcess> {
  const child = spawn(process.execPath, ["-e", IDLE_SCRIPT, ...markerArgs], { stdio: "ignore" });
  spawned.add(child);
  await new Promise<void>((resolve, reject) => {
    child.once("spawn", () => resolve());
    child.once("error", reject);
  });
  return child;
}

export function waitForExit(child: ChildProcess, timeoutMs = 5000): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`pid ${child.pid} did not exit`)), timeoutMs);
    child.once("exit", () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

export function hasExited(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null;
}

export async function killSpawned(): Promise<void> {
  for (const child of spawned) if (!hasExited(child)) child.kill("SIGKILL");
  await Promise.all([...spawned].map((c) => waitForExit(c)));
  spawned.clear();
}

export function makeTempHome(): Promise<string> {
  return mkdtemp(path.join(tmpdir(), "factory-daemon-test-"));
}

export function removeDir(dir: string): Promise<void> {
  return rm(dir, { recursive: true, force: true });
}

/** Plays factoryd for the detached child; see the comment at its top. */
export const FIXTURE_FACTORYD = fileURLToPath(new URL("./test-fixtures/factoryd.js", import.meta.url));
export const TEST_POLL_MS = 20;
export const TEST_STARTUP_TIMEOUT_MS = 10_000;

/** Pids of detached children started by a test; killed afterwards if still alive. */
export const detachedPids = new Set<number>();

export async function startFixture(home: string, version: string, extraEnv: NodeJS.ProcessEnv = {}): Promise<DetachResult> {
  const result = await startDetached({
    home,
    cliPath: FIXTURE_FACTORYD,
    env: { ...process.env, FIXTURE_VERSION: version, ...extraEnv },
    pollMs: TEST_POLL_MS,
    startupTimeoutMs: TEST_STARTUP_TIMEOUT_MS,
  });
  detachedPids.add(result.pid);
  return result;
}

export function killDetached(): void {
  for (const pid of detachedPids) if (isPidAlive(pid)) process.kill(pid, "SIGKILL");
  detachedPids.clear();
}

export async function waitUntilGone(pid: number, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (isPidAlive(pid)) {
    if (Date.now() > deadline) throw new Error(`pid ${pid} is still alive`);
    await new Promise((r) => setTimeout(r, TEST_POLL_MS));
  }
}
