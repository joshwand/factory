import { isActive } from "./runs.js";
import type { ProjectInfo, RunMessage, RunSummary, StepMessage, TaskItem } from "./types.js";

export interface DataState {
  projects: ProjectInfo[] | null;
  tasks: Record<string, TaskItem[]>;
  runs: RunSummary[] | null;
}

export const emptyState: DataState = { projects: null, tasks: {}, runs: null };

function mapTaskRuns(state: DataState, runId: number, change: (run: RunSummary) => RunSummary | null): DataState {
  const tasks: Record<string, TaskItem[]> = {};
  for (const [slug, list] of Object.entries(state.tasks)) {
    tasks[slug] = list.map((t) => (t.openRun?.id === runId ? { ...t, openRun: change(t.openRun) } : t));
  }
  return { ...state, tasks };
}

function mapRuns(state: DataState, runId: number, change: (run: RunSummary) => RunSummary): DataState {
  return state.runs ? { ...state, runs: state.runs.map((r) => (r.id === runId ? change(r) : r)) } : state;
}

/** True when the run is in the runs list or is some task's open run. */
export function isRunKnown(state: DataState, runId: number): boolean {
  if (state.runs?.some((r) => r.id === runId)) return true;
  return Object.values(state.tasks).some((list) => list.some((t) => t.openRun?.id === runId));
}

/**
 * Applies a `run` message to known runs. `known` is false for a run not seen before:
 * the caller must fetch it, because the message lacks its creation time and cost.
 */
export function applyRunMessage(state: DataState, msg: RunMessage): { state: DataState; known: boolean } {
  const known = isRunKnown(state, msg.id);
  const update = (run: RunSummary): RunSummary => ({
    ...run,
    state: msg.state,
    outcome: msg.outcome,
    updatedAt: msg.updatedAt,
    elapsedMs: isActive(msg.state) ? run.elapsedMs : Math.max(0, msg.updatedAt - run.createdAt),
  });
  const withRuns = mapRuns(state, msg.id, update);
  return { state: mapTaskRuns(withRuns, msg.id, (run) => (isActive(msg.state) ? update(run) : null)), known };
}

/** Applies a `step` message: the run's current step becomes the step that just changed. */
export function applyStepMessage(state: DataState, msg: StepMessage): DataState {
  const update = (run: RunSummary): RunSummary => ({ ...run, currentStepRole: msg.role });
  return mapTaskRuns(mapRuns(state, msg.runId, update), msg.runId, update);
}

/** True when a finished step carries a cost, which the message cannot add to the run total by itself. */
export const stepChangesCost = (msg: StepMessage): boolean => msg.endedAt !== null && msg.costUsd !== null;
