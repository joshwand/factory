import { ENGINE_EVENT, RUN_STATE, RUN_STATE_KIND, RUN_STATUS_KIND, STEP_ROLE, STEP_STATE, RUN_ABORTED_EVENT } from "./constants.js";
import { runStateChanges } from "./human-wait.js";
import type { MergeStepOutput } from "./merge.js";
import { replyableQuestions } from "./open-questions.js";
import type { Run, Step, Store } from "../store/index.js";

/** What the operator sees for a run: one kind, with only the fields that kind needs. Times are epoch milliseconds. */
export type RunStatus =
  | { kind: typeof RUN_STATUS_KIND.queued }
  | { kind: typeof RUN_STATUS_KIND.working; role: string | null; step: number | null; startedAt: number | null }
  | { kind: typeof RUN_STATUS_KIND.awaitingPlan; since: number }
  | { kind: typeof RUN_STATUS_KIND.question; role: string | null; askedAt: number }
  | { kind: typeof RUN_STATUS_KIND.mergeRefused; reason: string; since: number }
  | { kind: typeof RUN_STATUS_KIND.reviewBlocks; since: number }
  | { kind: typeof RUN_STATUS_KIND.ready; since: number }
  | { kind: typeof RUN_STATUS_KIND.blocked; step: string | null; at: number }
  | { kind: typeof RUN_STATUS_KIND.aborted; actor: string | null; fromState: string | null }
  | { kind: typeof RUN_STATUS_KIND.merged; mergedAt: number };

/** The store reads computeRunStatus makes. */
export type RunStatusStore = Pick<Store, "listSteps" | "openQuestions" | "listEvents" | "listDecisions" | "latestStepOutput">;

export interface RunStatusOptions {
  /**
   * True when the last review blocks and the automatic fix rounds are used up. Nothing supplies it yet:
   * the engine does not record that event, so the review-blocks status is not reachable until a follow-up
   * task records it and passes it here.
   */
  fixRoundLimitReached?: boolean;
}

/** The status of a run, computed from stored rows (no new columns). */
export function computeRunStatus(store: RunStatusStore, run: Run, options: RunStatusOptions = {}): RunStatus {
  const changes = runStateChanges(store, run);
  const lastChange = (to: string) => changes.filter((c) => (c.payload as { to?: string }).to === to).at(-1);
  const since = lastChange(run.state)?.at ?? run.updatedAt;

  if (run.state === RUN_STATE.awaitingHuman) return awaitingHumanStatus(store, run, since, options);

  const kind = RUN_STATE_KIND[run.state as keyof typeof RUN_STATE_KIND];
  switch (kind) {
    case RUN_STATUS_KIND.working: {
      const steps = store.listSteps(run.id);
      const step: Step | undefined = steps.filter((s) => s.state === STEP_STATE.running).at(-1) ?? steps.at(-1);
      // A step that is not running has ended, so its start time would count time the run is not spending on it.
      const running = step?.state === STEP_STATE.running;
      return { kind, role: step?.role ?? null, step: step?.ordinal ?? null, startedAt: running ? (step.startedAt ?? null) : null };
    }
    case RUN_STATUS_KIND.awaitingPlan:
      return { kind, since };
    case RUN_STATUS_KIND.blocked: {
      const blocked = store
        .listEvents({ projectId: run.projectId, taskId: run.taskId, kind: ENGINE_EVENT.blocked })
        .find((e) => (e.payload as { runId?: number }).runId === run.id);
      const step = (blocked?.payload as { step?: unknown } | undefined)?.step;
      return { kind, step: typeof step === "string" ? step : null, at: blocked?.at ?? since };
    }
    case RUN_STATUS_KIND.aborted: {
      const aborted = store
        .listEvents({ projectId: run.projectId, taskId: run.taskId, kind: RUN_ABORTED_EVENT })
        .find((e) => (e.payload as { runId?: number }).runId === run.id);
      const { actor, from } = (aborted?.payload ?? {}) as { actor?: unknown; from?: unknown };
      return { kind, actor: typeof actor === "string" ? actor : null, fromState: typeof from === "string" ? from : null };
    }
    case RUN_STATUS_KIND.merged: {
      const merged = store
        .listEvents({ projectId: run.projectId, taskId: run.taskId, kind: ENGINE_EVENT.merged })
        .find((e) => (e.payload as { runId?: number }).runId === run.id);
      return { kind, mergedAt: merged?.at ?? run.updatedAt };
    }
    default:
      return { kind: RUN_STATUS_KIND.queued };
  }
}

/** Splits awaiting-human by what the run waits for: a question, a refused merge, a blocking review, or the human's review. */
function awaitingHumanStatus(store: RunStatusStore, run: Run, since: number, options: RunStatusOptions): RunStatus {
  const questions = replyableQuestions(store, run);
  if (questions.length > 0) {
    const asked = questions[0]!;
    const step = store.listSteps(run.id).find((s) => s.id === asked.stepId);
    return { kind: RUN_STATUS_KIND.question, role: step?.role ?? null, askedAt: asked.askedAt };
  }
  const mergeStep = store
    .listSteps(run.id, run.round)
    .filter((s) => s.role === STEP_ROLE.merge)
    .at(-1);
  const merge = mergeStep ? (store.latestStepOutput(run.id, STEP_ROLE.merge, mergeStep.state, run.round) as MergeStepOutput | undefined) : undefined;
  if (merge?.status === "refused") return { kind: RUN_STATUS_KIND.mergeRefused, reason: merge.reason, since };
  if (options.fixRoundLimitReached) return { kind: RUN_STATUS_KIND.reviewBlocks, since };
  return { kind: RUN_STATUS_KIND.ready, since };
}
