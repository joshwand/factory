/** Assignee string that makes factory pick a task up; mirrors DEFAULT_TRIGGER_ASSIGNEE in packages/core/src/config/schema.ts. */
export const FACTORY_ASSIGNEE = "@factory";

/** True when the assignee list (absent in some payloads) contains the factory assignee (exact match, like the trigger rule). */
export function isAssignedToFactory(assignees: readonly string[] | undefined): boolean {
  return assignees?.includes(FACTORY_ASSIGNEE) ?? false;
}
