import type { RunSummary, TaskItem } from "./types.js";

/**
 * Run states that wait on the human. These are the engine's `awaiting-human` (ready for
 * review) and `blocked` states (packages/core/src/engine/constants.ts, RUN_STATE).
 * The engine has no separate agent-question state yet.
 */
export const NEEDS_HUMAN_STATES: readonly string[] = ["awaiting-human", "blocked"];

/** Run state after the branch is merged and the task closed. */
export const DONE_STATE = "done";

/** Run states after which a run is finished (packages/core/src/store/store.ts, TERMINAL_RUN_STATES). */
export const TERMINAL_STATES: readonly string[] = [DONE_STATE, "aborted"];

/** Run state while the engine merges an approved run: active, and not waiting on the human. */
export const MERGING_STATE = "merging";
/** Run state in which the human can approve. */
export const AWAITING_HUMAN_STATE = "awaiting-human";
/** Role of the step that merges an approved run (packages/core/src/engine/constants.ts, STEP_ROLE.merge). */
export const MERGE_STEP_ROLE = "merge";
/** State of a finished step (packages/core/src/engine/constants.ts, STEP_STATE.done). */
export const STEP_DONE_STATE = "done";
/** Error codes of a refused approve (packages/core/src/engine/constants.ts, APPROVE_ERROR_CODE). */
export const APPROVE_NOT_AWAITING_HUMAN_CODE = "not-awaiting-human";
export const APPROVE_OPEN_QUESTION_CODE = "open-question";

/** True when Approve is offered: the run awaits the human and no operator question is open. */
export const canApprove = (run: { state: string; openQuestion?: boolean }): boolean =>
  run.state === AWAITING_HUMAN_STATE && run.openQuestion !== true;

export const needsHuman = (state: string): boolean => NEEDS_HUMAN_STATES.includes(state);
export const isActive = (state: string): boolean => !TERMINAL_STATES.includes(state);

export interface NeedsYouItem {
  projectSlug: string;
  task: TaskItem;
  run: RunSummary;
}

/** Tasks whose open run waits on the human, across the given projects, longest wait first. */
export function needsYou(tasksBySlug: Record<string, TaskItem[]>): NeedsYouItem[] {
  const items: NeedsYouItem[] = [];
  for (const [projectSlug, tasks] of Object.entries(tasksBySlug)) {
    for (const task of tasks) {
      if (task.openRun && needsHuman(task.openRun.state)) items.push({ projectSlug, task, run: task.openRun });
    }
  }
  return items.sort((a, b) => a.run.updatedAt - b.run.updatedAt);
}

/** Keeps runs of one project, or all runs when no project is selected. */
export function filterRuns(runs: RunSummary[], project: string | undefined): RunSummary[] {
  return project === undefined ? runs : runs.filter((r) => r.projectSlug === project);
}

/** Active runs first, then the rest; each group newest first. */
export function sortRuns(runs: RunSummary[]): RunSummary[] {
  return [...runs].sort((a, b) => {
    const activeDiff = Number(isActive(b.state)) - Number(isActive(a.state));
    return activeDiff !== 0 ? activeDiff : b.createdAt - a.createdAt;
  });
}

/** The run's state for display; a queued run shows its place in the queue, such as "queued (#2)". */
export function stateLabel(run: { state: string; queuePosition?: number | null }): string {
  return run.state === "queued" && typeof run.queuePosition === "number" ? `${run.state} (#${run.queuePosition})` : run.state;
}
