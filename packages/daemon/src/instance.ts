import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { getProcessCommand, isFactorydCommand, isPidAlive } from "./process-info.js";

export const INSTANCE_FILENAME = "factoryd.json";

export interface InstanceInfo {
  pid: number;
  version: string;
  startedAt: string;
  /** HTTP port, present once the server is listening. */
  port?: number;
  /** API token for this start; present together with port. */
  token?: string;
}

/** factoryd.json holds the API token, so only the owner may read it. */
const INSTANCE_FILE_MODE = 0o600;

export class InstanceAlreadyRunningError extends Error {
  constructor(readonly info: InstanceInfo) {
    super(`factoryd is already running (pid ${info.pid}, started ${info.startedAt}, version ${info.version})`);
    this.name = "InstanceAlreadyRunningError";
  }
}

export function instanceFilePath(home: string): string {
  return path.join(home, INSTANCE_FILENAME);
}

export async function readInstance(home: string): Promise<InstanceInfo | undefined> {
  try {
    const parsed = JSON.parse(await readFile(instanceFilePath(home), "utf8")) as Partial<InstanceInfo>;
    if (typeof parsed.pid !== "number" || typeof parsed.version !== "string" || typeof parsed.startedAt !== "string") {
      return undefined;
    }
    return {
      pid: parsed.pid,
      version: parsed.version,
      startedAt: parsed.startedAt,
      ...(typeof parsed.port === "number" ? { port: parsed.port } : {}),
      ...(typeof parsed.token === "string" ? { token: parsed.token } : {}),
    };
  } catch {
    return undefined;
  }
}

/** Live means the pid exists and its command line is a factoryd. */
export async function isLiveInstance(info: InstanceInfo): Promise<boolean> {
  if (!isPidAlive(info.pid)) return false;
  return isFactorydCommand(await getProcessCommand(info.pid));
}

/** Writes the file via a temporary sibling and rename, so readers never see a partial file. */
export async function writeInstanceAtomic(home: string, info: InstanceInfo): Promise<void> {
  const target = instanceFilePath(home);
  const temp = `${target}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(temp, `${JSON.stringify(info, null, 2)}\n`, { mode: INSTANCE_FILE_MODE });
  try {
    await rename(temp, target);
  } catch (err) {
    await rm(temp, { force: true });
    throw err;
  }
}

/**
 * Takes the instance file for this process. Throws InstanceAlreadyRunningError when
 * a live factoryd holds it; a stale file (dead pid, or a reused pid running something
 * else) is replaced. Returns the stale record that was recovered, if any.
 */
export async function acquireInstance(
  home: string,
  info: InstanceInfo,
): Promise<{ recoveredStale: InstanceInfo | undefined }> {
  const existing = await readInstance(home);
  if (existing && existing.pid !== info.pid && (await isLiveInstance(existing))) {
    throw new InstanceAlreadyRunningError(existing);
  }
  await writeInstanceAtomic(home, info);
  return { recoveredStale: existing && existing.pid !== info.pid ? existing : undefined };
}

/** Removes the file only when it still names this pid. */
export async function releaseInstance(home: string, pid: number): Promise<void> {
  const existing = await readInstance(home);
  if (existing && existing.pid === pid) await rm(instanceFilePath(home), { force: true });
}

export type StopResult =
  | { status: "not-running" }
  | { status: "stale"; info: InstanceInfo }
  | { status: "stopped"; info: InstanceInfo }
  | { status: "timeout"; info: InstanceInfo };

export interface StopOptions {
  timeoutMs?: number;
  pollMs?: number;
}

export const DEFAULT_STOP_TIMEOUT_MS = 15_000;
const DEFAULT_STOP_POLL_MS = 100;

/** SIGTERM the recorded pid after confirming its command line is a factoryd, then wait for exit. */
export async function stopInstance(home: string, options: StopOptions = {}): Promise<StopResult> {
  const info = await readInstance(home);
  if (!info) return { status: "not-running" };
  if (!(await isLiveInstance(info))) return { status: "stale", info };
  process.kill(info.pid, "SIGTERM");
  const deadline = Date.now() + (options.timeoutMs ?? DEFAULT_STOP_TIMEOUT_MS);
  while (Date.now() < deadline) {
    if (!isPidAlive(info.pid)) return { status: "stopped", info };
    await new Promise((r) => setTimeout(r, options.pollMs ?? DEFAULT_STOP_POLL_MS));
  }
  return isPidAlive(info.pid) ? { status: "timeout", info } : { status: "stopped", info };
}
