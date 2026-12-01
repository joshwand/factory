import { RUN_STATE, STEP_ROLE, STEP_STATE } from "./constants.js";
import type { Run, Store } from "../store/index.js";

/**
 * The questions a reply can answer right now: the run is awaiting-human and the latest implement
 * step ended as asked, so its questions without a reply are open. Any other run has none.
 * RunEngine.reply and the run detail API both use this rule.
 */
export function replyableQuestions(store: Pick<Store, "listSteps" | "openQuestions">, run: Pick<Run, "id" | "state">) {
  if (run.state !== RUN_STATE.awaitingHuman) return [];
  const lastImplement = store.listSteps(run.id).filter((s) => s.role === STEP_ROLE.implement).at(-1);
  if (lastImplement?.state !== STEP_STATE.asked) return [];
  return store.openQuestions(run.id).filter((q) => q.stepId === lastImplement.id);
}
