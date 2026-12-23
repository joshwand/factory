/** Assignee string that makes factory pick a task up; mirrors DEFAULT_TRIGGER_ASSIGNEE in packages/core/src/config/schema.ts. */
export const FACTORY_ASSIGNEE = "@factory";

/** True when the assignee list (absent in some payloads) contains the factory assignee (exact match, like the trigger rule). */
export function isAssignedToFactory(assignees: readonly string[] | undefined, triggerAssignee?: string | null): boolean {
  return assignees?.includes(triggerAssignee ?? FACTORY_ASSIGNEE) ?? false;
}

/**
 * Whether the Assign to factory action is offered: the task is not in the project's done status, is not already
 * assigned to factory and has no open run. The server applies the same rules against the project's factory.yml.
 */
export function canAssignToFactory(task: {
  status: string;
  assignees: readonly string[] | undefined;
  doneStatus: string | null | undefined;
  hasOpenRun: boolean;
  /** The project's trigger assignee; the default factory assignee when absent. */
  triggerAssignee?: string | null;
}): boolean {
  return !task.hasOpenRun && task.status !== task.doneStatus && !isAssignedToFactory(task.assignees, task.triggerAssignee);
}
