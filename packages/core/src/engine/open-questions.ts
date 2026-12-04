import { ASKABLE_STEP_ROLES, RUN_STATE, STEP_STATE } from "./constants.js";
import type { Run, Step, Store } from "../store/index.js";

/** The asked step a reply can answer right now, with its questions that have no reply yet. */
export interface ReplyTarget {
  step: Step;
  questions: ReturnType<Store["openQuestions"]>;
}

/**
 * What a reply can answer right now: the run is awaiting-human and the latest step that may ask the
 * operator (implement or verify) ended as asked, so its questions without a reply are open. Any other
 * run has none.
 */
export function replyTarget(store: Pick<Store, "listSteps" | "openQuestions">, run: Pick<Run, "id" | "state">): ReplyTarget | undefined {
  if (run.state !== RUN_STATE.awaitingHuman) return undefined;
  const last = store
    .listSteps(run.id)
    .filter((s) => ASKABLE_STEP_ROLES.includes(s.role))
    .at(-1);
  if (last?.state !== STEP_STATE.asked) return undefined;
  return { step: last, questions: store.openQuestions(run.id).filter((q) => q.stepId === last.id) };
}

/** True when a reply can answer a question right now; RunEngine.approveRun and the run summary's `openQuestion` flag use this one rule. */
export function hasReplyableQuestion(store: Pick<Store, "listSteps" | "openQuestions">, run: Pick<Run, "id" | "state">): boolean {
  return replyableQuestions(store, run).length > 0;
}

/**
 * The questions a reply can answer right now (see replyTarget). RunEngine.reply and the run detail API
 * both use this rule.
 */
export function replyableQuestions(store: Pick<Store, "listSteps" | "openQuestions">, run: Pick<Run, "id" | "state">) {
  return replyTarget(store, run)?.questions ?? [];
}
