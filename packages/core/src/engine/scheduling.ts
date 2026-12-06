import type { Run, TaskSnapshot } from "../store/store.js";
import { RESUMABLE_RUN_STATES, RUN_STATE } from "./constants.js";

/** Task priority names in the order they are scheduled; a task with none (or an unknown one) comes after all of them. */
export const PRIORITY_ORDER: readonly string[] = ["high", "medium", "low"];

/** Where a run's task sorts when it has no ordinal. */
const NO_ORDINAL = Number.POSITIVE_INFINITY;

/**
 * True while the run is in a mid-flight state. It decides a run's sort rank and which runs the restart
 * override resumes; only runs the engine is processing count against the limits (see selectRunsToStart).
 */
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
 * The runs to start now. Only runs the engine is processing (`active`) occupy slots. With `resumeAll`
 * (the first pass after start, when mid-flight runs were interrupted) every mid-flight run starts whatever
 * the limits. Otherwise a mid-flight run that is not being processed (one a reply, approval or send-back
 * just moved out of awaiting-human) and a queued run both need a free slot in their project and overall,
 * and `ordered` gives the mid-flight ones the first free slots.
 */
export function selectRunsToStart(
  ordered: readonly Run[],
  active: ReadonlyMap<number, number>,
  limits: ConcurrencyLimits,
  resumeAll: boolean,
): Run[] {
  const perProject = new Map(active);
  let total = [...active.values()].reduce((sum, n) => sum + n, 0);
  const started: Run[] = [];
  for (const run of ordered) {
    const used = perProject.get(run.projectId) ?? 0;
    const forced = resumeAll && isInFlight(run);
    if (!forced && (total >= limits.global || used >= limits.forProject(run.projectId))) continue;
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
