import { type ChildProcess, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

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
