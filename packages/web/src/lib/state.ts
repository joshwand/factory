import { isActive } from "./runs.js";
import type { BuildStatus, ProjectInfo, RunMessage, RunSummary, StepMessage, TaskItem } from "./types.js";

export interface DataState {
  projects: ProjectInfo[] | null;
  tasks: Record<string, TaskItem[]>;
  runs: RunSummary[] | null;
  /** Build watcher state; null until the first load, or when the daemon does not report it. */
  build: BuildStatus | null;
  /** The highest step id seen in a `step` message, per run id. */
  highestStepId: Record<number, number>;
}

/** Step state of a step that ended by asking the operator a question (core STEP_STATE.asked). */
export const ASKED_STEP_STATE = "asked";

export const emptyState: DataState = { projects: null, tasks: {}, runs: null, build: null, highestStepId: {} };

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
    ...(msg.status ? { status: msg.status } : {}),
    elapsedMs: isActive(msg.state) ? run.elapsedMs : Math.max(0, msg.updatedAt - run.createdAt),
  });
  const withRuns = mapRuns(state, msg.id, update);
  return { state: mapTaskRuns(withRuns, msg.id, (run) => (isActive(msg.state) ? update(run) : null)), known };
}

/**
 * Applies a `step` message: the run's current step role follows the highest step id seen for
 * the run (the server summarizes a run by its last step), so an update to an earlier step
 * leaves the label alone. The run's open-question flag follows the same last step: it is set
 * while that step is asked and cleared otherwise.
 */
export function applyStepMessage(state: DataState, msg: StepMessage): DataState {
  if (msg.id < (state.highestStepId[msg.runId] ?? 0)) return state;
  const update = (run: RunSummary): RunSummary => ({
    ...run,
    currentStepRole: msg.role,
    ...(msg.runStatus ? { status: msg.runStatus } : {}),
    openQuestion: msg.state === ASKED_STEP_STATE,
    ...(msg.state === ASKED_STEP_STATE ? {} : { openQuestions: [] }),
  });
  const next = mapTaskRuns(mapRuns(state, msg.runId, update), msg.runId, update);
  return { ...next, highestStepId: { ...next.highestStepId, [msg.runId]: msg.id } };
}

const taskNumber = (taskId: string): number => {
  const match = /(\d+)(?!.*\d)/.exec(taskId);
  return match ? Number(match[1]) : Number.POSITIVE_INFINITY;
};

/** Orders tasks by the numeric part of their id (TASK-2 before TASK-10), ties by id. */
export function sortTasksById(tasks: TaskItem[]): TaskItem[] {
  return [...tasks].sort((a, b) => taskNumber(a.taskId) - taskNumber(b.taskId) || (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0));
}

/** True when a finished step carries a cost, which the message cannot add to the run total by itself. */
export const stepChangesCost = (msg: StepMessage): boolean => msg.endedAt !== null && msg.costUsd !== null;
