import type { MergeOutput, RunStatus, RunSummary, StepRecord, TaskItem } from "./types.js";

/**
 * Run states that wait on the human. These are the engine's `awaiting-human` (ready for
 * review, or an agent's question), `awaiting-plan` (a plan waits for approval) and `blocked`
 * states (packages/core/src/engine/constants.ts, RUN_STATE).
 */
export const NEEDS_HUMAN_STATES: readonly string[] = ["awaiting-human", "awaiting-plan", "blocked"];

/** Run state after the branch is merged and the task closed. */
export const DONE_STATE = "done";

/** Run states after which a run is finished (packages/core/src/store/store.ts, TERMINAL_RUN_STATES). */
export const TERMINAL_STATES: readonly string[] = [DONE_STATE, "aborted"];

/** Run state while the engine merges an approved run: active, and not waiting on the human. */
export const MERGING_STATE = "merging";
/** Run state in which the human can approve. */
export const AWAITING_HUMAN_STATE = "awaiting-human";
/** Run state in which the human can approve the plan. */
export const AWAITING_PLAN_STATE = "awaiting-plan";
/** What the board card and the Needs you strip call a run that waits for the human, by run state; other states show as they are. */
export const STATE_LABELS: Readonly<Record<string, string>> = {
  [AWAITING_HUMAN_STATE]: "Ready for review",
  [AWAITING_PLAN_STATE]: "Spec Review",
};
/** What started a fix round, by fix source (packages/core/src/engine/constants.ts, FIX_SOURCE); a source not listed shows as it is. */
export const FIX_SOURCE_LABELS: Readonly<Record<string, string>> = {
  review: "review",
  verify: "failed verify",
  human: "human comment",
  conflict: "merge conflict",
};
/** Error codes of a refused plan approval (packages/core/src/engine/constants.ts, APPROVE_PLAN_ERROR_CODE). */
export const APPROVE_PLAN_NOT_AWAITING_CODE = "not-awaiting-plan";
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

/** True when Approve specification is offered: the run waits for its plan to be approved. */
export const canApprovePlan = (run: { state: string }): boolean => run.state === AWAITING_PLAN_STATE;

/** The merge refusal reason and run status kind of a merge that hit a conflict (core MERGE_REFUSAL.conflict, RUN_STATUS_KIND.mergeRefused). */
export const MERGE_CONFLICT_REASON = "conflict";
export const MERGE_REFUSED_STATUS_KIND = "merge-refused";

/**
 * True when Resolve merge conflicts is offered on the task page: the run waits for review with no open question and
 * its newest step is the merge step, whose output is a refusal for a conflict.
 */
export function canResolveConflicts(
  state: string,
  openQuestion: boolean,
  merge: MergeOutput | null | undefined,
  steps: readonly Pick<StepRecord, "role">[] | undefined,
): boolean {
  return state === AWAITING_HUMAN_STATE && !openQuestion && steps?.at(-1)?.role === MERGE_STEP_ROLE && merge?.status === "refused" && merge.reason === MERGE_CONFLICT_REASON;
}

/** The same decision for the board card, which has only the run's status: a merge refused for a conflict. */
export function canResolveConflictsFromStatus(state: string, openQuestion: boolean, status: RunStatus | undefined): boolean {
  return state === AWAITING_HUMAN_STATE && !openQuestion && status?.kind === MERGE_REFUSED_STATUS_KIND && status.reason === MERGE_CONFLICT_REASON;
}

export const needsHuman = (state: string): boolean => NEEDS_HUMAN_STATES.includes(state);
export const isActive = (state: string): boolean => !TERMINAL_STATES.includes(state);

/** Run state of a run that waits its turn for the project's engine slot. */
export const QUEUED_STATE = "queued";

/**
 * True when an agent or the engine is doing work now: the run is open, does not wait on the human and is not queued.
 * `claimed` counts as working because the engine has taken the run and is starting it.
 */
export const isWorking = (state: string): boolean => isActive(state) && !needsHuman(state) && state !== QUEUED_STATE;

/** Chip class for a run's state: orange when it waits on the human, teal while working, green when finished, blue for queued. */
export function runChipClass(state: string): string {
  if (needsHuman(state)) return "chip-needs-you";
  if (isWorking(state)) return "chip-active";
  return isActive(state) ? "chip-run" : "chip-done";
}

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

/** The run's state for display: the waiting states get their plain names, a queued run shows its place in the queue, such as "queued (#2)". */
export function stateLabel(run: string | { state: string; queuePosition?: number | null }): string {
  const state = typeof run === "string" ? run : run.state;
  if (typeof run !== "string" && state === "queued" && typeof run.queuePosition === "number") return `${state} (#${run.queuePosition})`;
  return STATE_LABELS[state] ?? state;
}

/** What a run waits on: an answer to an agent question, a review, an unblock, plan approval, or nothing. */
export type WaitingOn = "question" | "review" | "unblock" | "plan" | "nothing";

/** Run state of a blocked run. */
export const BLOCKED_RUN_STATE = "blocked";

/** Says what a run waits on. An `awaiting-human` run waits on a question while one is open and on review otherwise; the reply box and the review actions use this so they are never shown together. */
export function waitingOn(run: { state: string; openQuestion?: boolean }): WaitingOn {
  if (run.state === BLOCKED_RUN_STATE) return "unblock";
  if (run.state === AWAITING_PLAN_STATE) return "plan";
  if (run.state === AWAITING_HUMAN_STATE) return run.openQuestion === true ? "question" : "review";
  return "nothing";
}

/**
 * True when the abort of a run with live work is offered: the run is open and is not blocked (its own buttons),
 * waiting for plan approval (the plan buttons) or merging (the engine refuses to abort a merge).
 * Mirrors LIVE_ABORT_RUN_STATES in packages/core/src/engine/constants.ts.
 */
export const canAbortLive = (run: { state: string }): boolean =>
  isActive(run.state) && run.state !== BLOCKED_RUN_STATE && run.state !== AWAITING_PLAN_STATE && run.state !== MERGING_STATE;

/** Error codes of a refused send back (packages/core/src/engine/constants.ts, SEND_BACK_ERROR_CODE). */
export const SEND_BACK_NOT_SENDABLE_CODE = "not-sendable";
export const SEND_BACK_OPEN_QUESTION_CODE = "open-question";
export const SEND_BACK_EMPTY_COMMENT_CODE = "empty-comment";

/** Error codes of a refused resolve-conflicts request (core RESOLVE_CONFLICTS_ERROR_CODE). */
export const RESOLVE_CONFLICTS_NOT_CONFLICTED_CODE = "not-conflicted";
export const RESOLVE_CONFLICTS_OPEN_QUESTION_CODE = "open-question";
export const RESOLVE_CONFLICTS_BUSY_CODE = "busy";
export const RESOLVE_CONFLICTS_MERGE_FAILED_CODE = "merge-failed";
