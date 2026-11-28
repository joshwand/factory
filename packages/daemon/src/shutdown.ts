import type { Store } from "@factory/core";
import { type Logger, silentLogger } from "./logger.js";

export const RUNNING_STEP_STATE = "running";
export const INTERRUPTED_STEP_STATE = "interrupted";
export const DEFAULT_CLEANUP_TIMEOUT_MS = 10_000;

export type CleanupCallback = () => void | Promise<void>;

/** Components register cleanup (abort queries, stop dev servers, kill watch children). */
export class ShutdownRegistry {
  private readonly callbacks = new Map<symbol, { name: string; fn: CleanupCallback }>();

  /** Returns a function that unregisters the callback. */
  register(name: string, fn: CleanupCallback): () => void {
    const key = Symbol(name);
    this.callbacks.set(key, { name, fn });
    return () => {
      this.callbacks.delete(key);
    };
  }

  get size(): number {
    return this.callbacks.size;
  }

  /**
   * Runs every callback concurrently (latest registered started first) and waits at
   * most timeoutMs in total. A throwing or slow callback is logged and does not
   * stop the others.
   */
  async runAll(timeoutMs: number = DEFAULT_CLEANUP_TIMEOUT_MS, log: Logger = silentLogger): Promise<void> {
    const entries = [...this.callbacks.values()].reverse();
    this.callbacks.clear();
    const runs = entries.map(async ({ name, fn }) => {
      try {
        await fn();
        log.info("shutdown callback done", { name });
      } catch (err) {
        log.error("shutdown callback failed", { name, error: (err as Error).message });
      }
    });
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), timeoutMs);
    });
    const outcome = await Promise.race([Promise.all(runs).then(() => "done" as const), timedOut]);
    clearTimeout(timer);
    if (outcome === "timeout") log.warn("shutdown callbacks timed out", { timeoutMs });
  }
}

/** Marks every step in state "running" as "interrupted". Keeps child_pid for orphan cleanup. */
export function markRunningStepsInterrupted(store: Store, log: Logger = silentLogger): number {
  const steps = store.listStepsInState(RUNNING_STEP_STATE);
  for (const step of steps) {
    store.updateStep(step.id, { state: INTERRUPTED_STEP_STATE, endedAt: Date.now() });
    log.info("step marked interrupted", { stepId: step.id, runId: step.runId, role: step.role });
  }
  return steps.length;
}
