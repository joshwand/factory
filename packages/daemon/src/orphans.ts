import type { Store } from "@factory/core";
import { type Logger, silentLogger } from "./logger.js";
import { getProcessCommand, isClaudeCommand, isPidAlive } from "./process-info.js";
import { INTERRUPTED_STEP_STATE, RUNNING_STEP_STATE } from "./shutdown.js";

export interface OrphanAction {
  stepId: number;
  pid: number;
  action: "terminated" | "gone" | "skipped-not-claude";
  command?: string;
}

/**
 * For every running or interrupted step with a recorded child pid: if the pid is
 * alive and its command line is the SDK's claude binary, send SIGTERM. A pid whose
 * command does not match is never signalled.
 */
export async function cleanupOrphans(store: Store, log: Logger = silentLogger): Promise<OrphanAction[]> {
  const steps = [...store.listStepsInState(RUNNING_STEP_STATE), ...store.listStepsInState(INTERRUPTED_STEP_STATE)];
  const actions: OrphanAction[] = [];
  for (const step of steps) {
    if (step.childPid === null) continue;
    const pid = step.childPid;
    let action: OrphanAction;
    if (!isPidAlive(pid)) {
      action = { stepId: step.id, pid, action: "gone" };
    } else {
      const command = await getProcessCommand(pid);
      if (isClaudeCommand(command)) {
        try {
          process.kill(pid, "SIGTERM");
          action = { stepId: step.id, pid, action: "terminated", command };
        } catch {
          action = { stepId: step.id, pid, action: "gone" };
        }
      } else {
        action = { stepId: step.id, pid, action: "skipped-not-claude", command };
      }
    }
    log.info("orphan check", { ...action });
    actions.push(action);
  }
  return actions;
}
