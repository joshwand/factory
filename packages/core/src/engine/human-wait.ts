import { ENGINE_EVENT, RUN_STATE } from "./constants.js";
import type { Decision, Run, Store, StoredEvent } from "../store/index.js";

/** Run states in which the run waits for a human decision. */
export const HUMAN_WAIT_STATES: readonly string[] = [RUN_STATE.awaitingHuman, RUN_STATE.awaitingPlan];

/** The run's state changes, oldest first. */
export function runStateChanges(store: Pick<Store, "listEvents">, run: Pick<Run, "id" | "projectId" | "taskId">): StoredEvent[] {
  return store
    .listEvents({ projectId: run.projectId, taskId: run.taskId })
    .filter((e) => e.kind === ENGINE_EVENT.stateChanged && (e.payload as { runId?: number }).runId === run.id)
    .reverse();
}

/**
 * How long the run had waited for the human when each decision was recorded, in milliseconds by decision id.
 * A decision made while the run was not waiting (an abort of a live run, an abort of a blocked run) maps to null.
 * State changes written in the same millisecond as the decision are its own effects and do not end the wait.
 */
export function humanWaitMs(store: Pick<Store, "listEvents" | "listDecisions">, run: Pick<Run, "id" | "projectId" | "taskId">): Map<number, number | null> {
  const changes = runStateChanges(store, run);
  const waits = new Map<number, number | null>();
  for (const decision of store.listDecisions(run.id)) waits.set(decision.id, waitBefore(changes, decision));
  return waits;
}

function waitBefore(changes: readonly { at: number; payload: unknown }[], decision: Pick<Decision, "at">): number | null {
  let since: number | null = null;
  for (const change of changes) {
    if (change.at >= decision.at) break;
    since = HUMAN_WAIT_STATES.includes((change.payload as { to?: string }).to ?? "") ? change.at : null;
  }
  return since === null ? null : decision.at - since;
}
