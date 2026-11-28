/** Added to every step prompt: factory owns the task record and the agent must leave it alone. */
export const FACTORY_TASK_OWNERSHIP_NOTICE =
  "Factory owns this task's status, assignee, notes and other fields in the Backlog folder. " +
  "Do not change them: do not run `backlog task edit` or any other backlog command that writes, " +
  "and do not edit files under the backlog folder, even if the project's CLAUDE.md says to. " +
  "Factory records your progress from your final summary. Any change you make there is reverted after the step.";
