import path from "node:path";
import { Store } from "@factory/core";
import { type DetachResult, startDetached } from "./detach.js";
import { STATE_DB_FILENAME } from "./factoryd.js";
import { type InstanceInfo, type StopOptions, isLiveInstance, readInstance, stopInstance } from "./instance.js";

export const RESTART_COMMAND_NAME = "restart";
export const RESTART_NOW_FLAG = "now";
export const RESTART_WAIT_TIMEOUT_FLAG = "wait-timeout";
/** How long restart waits for running steps to finish before giving up. */
export const DEFAULT_RESTART_WAIT_TIMEOUT_MS = 30 * 60_000;
const DEFAULT_IDLE_POLL_MS = 2_000;
/** Interval between "still waiting" lines while restart waits for running steps. */
const DEFAULT_PROGRESS_INTERVAL_MS = 60_000;
const RUNNING_STEP_STATE = "running";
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
  /** Skip waiting for running steps (`--now`). */
  now?: boolean;
  waitTimeoutMs?: number;
  /** Interval between store checks while waiting. */
  pollMs?: number;
  progressIntervalMs?: number;
  stop?: StopOptions;
  /** Starts the new factoryd; defaults to startDetached for the home. */
  start?: (home: string) => Promise<DetachResult>;
  isLive?: (info: InstanceInfo) => Promise<boolean>;
  write?: (line: string) => void;
}

function formatElapsed(ms: number): string {
  const seconds = Math.round(ms / MS_PER_SECOND);
  if (seconds < SECONDS_PER_MINUTE) return `${seconds}s`;
  return `${Math.floor(seconds / SECONDS_PER_MINUTE)}m${String(seconds % SECONDS_PER_MINUTE).padStart(2, "0")}s`;
}

/** One description per running step: `run <id> (<task>, <role>)`. */
function describeRunningSteps(store: Store): string[] {
  return store.listStepsInState(RUNNING_STEP_STATE).map((step) => {
    const run = store.getRun(step.runId);
    return `run ${step.runId} (${run?.taskId ?? "unknown task"}, ${step.role})`;
  });
}

/**
 * Polls the store until no step is running. Writes what it waits for once, then a progress
 * line every progress interval; throws RestartError when the timeout passes.
 */
async function waitForIdle(options: RestartOptions, write: (line: string) => void): Promise<void> {
  const timeoutMs = options.waitTimeoutMs ?? DEFAULT_RESTART_WAIT_TIMEOUT_MS;
  const pollMs = options.pollMs ?? DEFAULT_IDLE_POLL_MS;
  const progressMs = options.progressIntervalMs ?? DEFAULT_PROGRESS_INTERVAL_MS;
  const store = Store.open(path.join(options.home, STATE_DB_FILENAME));
  try {
    const started = Date.now();
    let running = describeRunningSteps(store);
    if (running.length === 0) return;
    write(`waiting for running steps to finish before restarting (--${RESTART_NOW_FLAG} skips the wait): ${running.join(", ")}`);
    let nextProgress = started + progressMs;
    for (;;) {
      await new Promise((r) => setTimeout(r, pollMs));
      running = describeRunningSteps(store);
      if (running.length === 0) {
        write(`no steps running after ${formatElapsed(Date.now() - started)}; restarting`);
        return;
      }
      const now = Date.now();
      if (now - started >= timeoutMs) {
        throw new RestartError(
          `gave up after ${formatElapsed(timeoutMs)} waiting for running steps: ${running.join(", ")}; factoryd was not restarted. ` +
            `Use --${RESTART_NOW_FLAG} to restart anyway (running steps are interrupted and resume on the next start)`,
        );
      }
      if (now >= nextProgress) {
        write(`still waiting (${formatElapsed(now - started)}): ${running.join(", ")}`);
        nextProgress = now + progressMs;
      }
    }
  } finally {
    store.close();
  }
}

function startedLine(result: DetachResult): string {
  return `started factoryd ${result.version} (pid ${result.pid}), port ${result.port}`;
}

/**
 * `factory restart [--now] [--wait-timeout <duration>]`: waits until no step is running
 * (unless now), stops the running factoryd through factoryd.json and starts a detached one
 * from the CLI build on disk. With no factoryd.json, or a stale one, it only starts. Returns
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

  if (!options.now) await waitForIdle(options, write);
  const stopped = await stopInstance(home, options.stop);
  if (stopped.status === "timeout") {
    throw new RestartError(
      `sent SIGTERM to factoryd (pid ${stopped.info.pid}) but it is still running; not starting a second instance`,
    );
  }
  const result = await start(home);
  return `restarted factoryd: ${info.version} (pid ${info.pid}) -> ${result.version} (pid ${result.pid}), port ${result.port}`;
}
