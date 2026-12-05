import type { Run, TaskSnapshot } from "../store/store.js";
import { RESUMABLE_RUN_STATES, RUN_STATE } from "./constants.js";

/** Task priority names in the order they are scheduled; a task with none (or an unknown one) comes after all of them. */
export const PRIORITY_ORDER: readonly string[] = ["high", "medium", "low"];

/** Where a run's task sorts when it has no ordinal. */
const NO_ORDINAL = Number.POSITIVE_INFINITY;

/** True while the run counts against the concurrency limits. */
export function isInFlight(run: Run): boolean {
  return RESUMABLE_RUN_STATES.includes(run.state);
}

/** The scheduling keys of a run's task, read from the watcher's snapshot of the Backlog task. */
export function taskOrderKey(snapshot: TaskSnapshot | undefined): { priority: number; ordinal: number } {
  const raw = (snapshot?.raw ?? undefined) as { priority?: unknown; ordinal?: unknown } | undefined;
  const priority = typeof raw?.priority === "string" ? PRIORITY_ORDER.indexOf(raw.priority.toLowerCase()) : -1;
  return {
    priority: priority < 0 ? PRIORITY_ORDER.length : priority,
    ordinal: typeof raw?.ordinal === "number" ? raw.ordinal : NO_ORDINAL,
  };
}

/** Rank of a run's state within its project: merging first, then mid-flight, then queued; other states are not schedulable. */
function stateRank(run: Run): number {
  if (run.state === RUN_STATE.merging) return 0;
  if (isInFlight(run)) return 1;
  if (run.state === RUN_STATE.queued) return 2;
  return -1;
}

/**
 * The schedulable runs of the given open runs in the order the engine takes them: within a project a
 * merging run, then mid-flight runs, then queued runs by task priority, task ordinal and run id.
 * The same keys order runs across projects, so a merging run of one project goes before a queued run of another.
 */
export function orderRuns(runs: readonly Run[], snapshotFor: (run: Run) => TaskSnapshot | undefined): Run[] {
  const keyed = runs
    .filter((run) => stateRank(run) >= 0)
    .map((run) => ({ run, rank: stateRank(run), ...taskOrderKey(run.state === RUN_STATE.queued ? snapshotFor(run) : undefined) }));
  keyed.sort((a, b) => a.rank - b.rank || a.priority - b.priority || a.ordinal - b.ordinal || a.run.id - b.run.id);
  return keyed.map((k) => k.run);
}

export interface ConcurrencyLimits {
  global: number;
  /** The limit of one project; a project the function cannot answer for uses the default. */
  forProject: (projectId: number) => number;
}

/**
 * The runs to start now. Runs already mid-flight (but not being processed, as after a restart) always
 * start, since they are in flight already. A queued run starts only while both its project and the whole
 * factory are under their limits. `active` holds the ids of runs the engine is processing right now.
 */
export function selectRunsToStart(
  ordered: readonly Run[],
  open: readonly Run[],
  active: ReadonlySet<number>,
  limits: ConcurrencyLimits,
): Run[] {
  const inFlight = new Set(open.filter((run) => isInFlight(run) || active.has(run.id)).map((run) => run.id));
  const perProject = new Map<number, number>();
  for (const run of open) {
    if (inFlight.has(run.id)) perProject.set(run.projectId, (perProject.get(run.projectId) ?? 0) + 1);
  }
  let total = inFlight.size;
  const started: Run[] = [];
  for (const run of ordered) {
    if (active.has(run.id)) continue;
    if (isInFlight(run)) {
      started.push(run);
      continue;
    }
    const used = perProject.get(run.projectId) ?? 0;
    if (total >= limits.global || used >= limits.forProject(run.projectId)) continue;
    perProject.set(run.projectId, used + 1);
    total += 1;
    started.push(run);
  }
  return started;
}

/**
 * Queue positions for the queued runs: position 1 is the next queued run that would start when a slot
 * frees, counted across the whole queue in scheduler order. Runs that are not queued have no entry.
 */
export function queuePositions(open: readonly Run[], snapshotFor: (run: Run) => TaskSnapshot | undefined): Map<number, number> {
  const queued = orderRuns(open.filter((run) => run.state === RUN_STATE.queued), snapshotFor);
  return new Map(queued.map((run, index) => [run.id, index + 1]));
}
