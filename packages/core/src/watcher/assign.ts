import type { TriggerRule } from "./trigger.js";

export const ASSIGN_REFUSAL = {
  done: "task-done",
  alreadyAssigned: "already-assigned",
  openRun: "open-run",
} as const;

export type AssignRefusal = (typeof ASSIGN_REFUSAL)[keyof typeof ASSIGN_REFUSAL];

export type AssignPlan =
  | {
      ok: true;
      /** The task's assignees plus the trigger assignee, other assignees kept in order. */
      assignees: string[];
      /** The ready status to move the task to; undefined when it is already there. */
      status: string | undefined;
    }
  | { ok: false; refusal: AssignRefusal };

/**
 * Plans the change that makes a task start the way the trigger rule says: add the trigger
 * assignee and move the task to the ready status. Refuses a done task, a task that already
 * has the trigger assignee and a task with an open run. Pure.
 */
export function planAssignment(
  rule: TriggerRule,
  task: { status: string; assignees: readonly string[] },
  hasOpenRun: boolean,
): AssignPlan {
  if (task.status === rule.doneStatus) return { ok: false, refusal: ASSIGN_REFUSAL.done };
  if (task.assignees.includes(rule.assignee)) return { ok: false, refusal: ASSIGN_REFUSAL.alreadyAssigned };
  if (hasOpenRun) return { ok: false, refusal: ASSIGN_REFUSAL.openRun };
  return {
    ok: true,
    assignees: [...task.assignees, rule.assignee],
    status: task.status === rule.readyStatus ? undefined : rule.readyStatus,
  };
}
