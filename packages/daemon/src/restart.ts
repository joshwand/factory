import path from "node:path";
import { type ActiveWork, ReadOnlyDatabaseError, listActiveWork, openDatabaseReadOnly } from "@factory/core";
import { startPreviousBuild, shortReason } from "./build-backup.js";
import { type DetachResult, startDetached } from "./detach.js";
import { STATE_DB_FILENAME } from "./factoryd.js";
import { type InstanceInfo, type StopOptions, isLiveInstance, readInstance, stopInstance } from "./instance.js";

export const RESTART_COMMAND_NAME = "restart";
export const RESTART_NOW_FLAG = "now";
export const RESTART_WAIT_TIMEOUT_FLAG = "wait-timeout";
/** How long restart waits for running work (running steps, mid-flight runs) to finish before giving up. */
export const DEFAULT_RESTART_WAIT_TIMEOUT_MS = 30 * 60_000;
const DEFAULT_IDLE_POLL_MS = 2_000;
/** Interval between "still waiting" lines while restart waits for running work. */
const DEFAULT_PROGRESS_INTERVAL_MS = 60_000;
const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;

export class RestartError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RestartError";
  }
}

export interface RestartOptions {
  home: string;
  /** Skip waiting for running work (`--now`). */
  now?: boolean;
  waitTimeoutMs?: number;
  /** Interval between store checks while waiting. */
  pollMs?: number;
  progressIntervalMs?: number;
  stop?: StopOptions;
  /** Starts the new factoryd; defaults to startDetached for the home. */
  start?: (home: string) => Promise<DetachResult>;
  /**
   * Starts the previous build when the new one fails to start, after the old factoryd stopped.
   * Defaults to the backup copy factoryd made when it started; unset when `start` is replaced.
   */
  startFallback?: (home: string, reason: string) => Promise<DetachResult>;
  isLive?: (info: InstanceInfo) => Promise<boolean>;
  write?: (line: string) => void;
}

/**
 * True when no step is running and no run is in a mid-flight state, read through a read-only
 * connection (the same check `factory restart` waits on). False when the database cannot be read.
 */
export function isIdle(home: string): boolean {
  let db: ReturnType<typeof openDatabaseReadOnly>;
  try {
    db = openDatabaseReadOnly(path.join(home, STATE_DB_FILENAME));
  } catch (err) {
    if (err instanceof ReadOnlyDatabaseError) return false;
    throw err;
  }
  try {
    return listActiveWork(db).length === 0;
  } finally {
    db.close();
  }
}

/** Elapsed time as `250ms`, `42s` or `3m05s`. */
export function formatElapsed(ms: number): string {
  if (ms < MS_PER_SECOND) return `${Math.round(ms)}ms`;
  const seconds = Math.round(ms / MS_PER_SECOND);
  if (seconds < SECONDS_PER_MINUTE) return `${seconds}s`;
  return `${Math.floor(seconds / SECONDS_PER_MINUTE)}m${String(seconds % SECONDS_PER_MINUTE).padStart(2, "0")}s`;
}

/** `run <id> (<task>, <step role or run state>)` for each piece of work in flight. */
function describeActiveWork(work: ActiveWork[]): string[] {
  return work.map((w) => `run ${w.runId} (${w.taskId}, ${w.activity})`);
}

/**
 * Polls state.db through a read-only connection (never created, never migrated) until no
 * step is running and no run is in a mid-flight state, or until the factoryd it waits on is gone
 * (nothing is left to finish the work, so waiting longer is pointless). Writes what it waits for once, then
 * a progress line every progress interval; throws RestartError when the timeout passes or
 * the database cannot be read.
 */
async function waitForIdle(
  options: RestartOptions,
  info: InstanceInfo,
  isLive: (info: InstanceInfo) => Promise<boolean>,
  write: (line: string) => void,
): Promise<"idle" | "exited"> {
  const timeoutMs = options.waitTimeoutMs ?? DEFAULT_RESTART_WAIT_TIMEOUT_MS;
  const pollMs = options.pollMs ?? DEFAULT_IDLE_POLL_MS;
  const progressMs = options.progressIntervalMs ?? DEFAULT_PROGRESS_INTERVAL_MS;
  const dbPath = path.join(options.home, STATE_DB_FILENAME);
  let db: ReturnType<typeof openDatabaseReadOnly>;
  try {
    db = openDatabaseReadOnly(dbPath);
  } catch (err) {
    if (err instanceof ReadOnlyDatabaseError) {
      throw new RestartError(
        `cannot check for running work: ${err.message}; factoryd was not restarted (--${RESTART_NOW_FLAG} skips the check)`,
      );
    }
    throw err;
  }
  try {
    const started = Date.now();
    const exited = async (): Promise<boolean> => {
      if (await isLive(info)) return false;
      write(`factoryd (pid ${info.pid}) is no longer running; not waiting for its work; starting a new one`);
      return true;
    };
    if (await exited()) return "exited";
    let running = describeActiveWork(listActiveWork(db));
    if (running.length === 0) return "idle";
    write(`waiting for running work to finish before restarting (--${RESTART_NOW_FLAG} skips the wait): ${running.join(", ")}`);
    let nextProgress = started + progressMs;
    for (;;) {
      await new Promise((r) => setTimeout(r, pollMs));
      if (await exited()) return "exited";
      running = describeActiveWork(listActiveWork(db));
      if (running.length === 0) {
        write(`no work running after ${formatElapsed(Date.now() - started)}; restarting`);
        return "idle";
      }
      const now = Date.now();
      if (now - started >= timeoutMs) {
        throw new RestartError(
          `gave up after ${formatElapsed(timeoutMs)} waiting for running work: ${running.join(", ")}; factoryd was not restarted. ` +
            `Use --${RESTART_NOW_FLAG} to restart anyway (running work is interrupted and resumes on the next start)`,
        );
      }
      if (now >= nextProgress) {
        write(`still waiting (${formatElapsed(now - started)}): ${running.join(", ")}`);
        nextProgress = now + progressMs;
      }
    }
  } finally {
    db.close();
  }
}

function startedLine(result: DetachResult): string {
  return `started factoryd ${result.version} (pid ${result.pid}), port ${result.port}`;
}

/**
 * `factory restart [--now] [--wait-timeout <duration>]`: waits until no work is running
 * (unless now), stops the running factoryd through factoryd.json and starts a detached one
 * from the CLI build on disk. With no factoryd.json, or a stale one, it only starts; the same
 * when the factoryd it waits on exits during the wait. Returns
 * the final line; throws RestartError when the wait times out or the old factoryd does not stop.
 */
export async function runRestart(options: RestartOptions): Promise<string> {
  const { home } = options;
  const write = options.write ?? ((line: string) => process.stdout.write(`${line}\n`));
  const start = options.start ?? ((h: string) => startDetached({ home: h }));
  const isLive = options.isLive ?? isLiveInstance;

  const info = await readInstance(home);
  if (!info) {
    write("factoryd is not running (no factoryd.json); starting it");
    return startedLine(await start(home));
  }
  if (!(await isLive(info))) {
    write(`factoryd.json names pid ${info.pid}, which is not a running factoryd; starting a new one`);
    return startedLine(await start(home));
  }

  if (!options.now && (await waitForIdle(options, info, isLive, write)) === "exited") return startedLine(await start(home));
  const stopped = await stopInstance(home, options.stop);
  if (stopped.status === "timeout") {
    throw new RestartError(
      `sent SIGTERM to factoryd (pid ${stopped.info.pid}) but it is still running; not starting a second instance`,
    );
  }
  let result: DetachResult;
  try {
    result = await start(home);
  } catch (err) {
    const fallback = options.startFallback ?? (options.start ? undefined : startPreviousBuild);
    if (!fallback) throw err;
    const reason = shortReason(err instanceof Error ? err.message : String(err));
    write(`the new build failed to start (${reason}); starting the previous build`);
    let previous: DetachResult;
    try {
      previous = await fallback(home, reason);
    } catch (fallbackErr) {
      throw new RestartError(
        `the new build failed to start (${reason}) and the previous build could not be started: ${fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)}`,
      );
    }
    throw new RestartError(
      `the new build failed to start (${reason}); started the previous build instead: ${previous.version} (pid ${previous.pid}), port ${previous.port}`,
    );
  }
  return `restarted factoryd: ${info.version} (pid ${info.pid}) -> ${result.version} (pid ${result.pid}), port ${result.port}`;
}
