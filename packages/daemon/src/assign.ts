import { type BacklogAdapter, type Project, type TaskSnapshot, type WriteResult, loadProject, planAssignment, ASSIGN_REFUSAL, type AssignRefusal, triggerRuleFor } from "@factory/core";

export const ASSIGN_ERROR_CODE = {
  ...ASSIGN_REFUSAL,
  projectUnavailable: "project-unavailable",
  /** The assignee was written but the move to the ready status failed. */
  statusNotWritten: "assigned-not-ready",
} as const;

export class AssignError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "AssignError";
  }
}

export interface AssignResult {
  assignees: string[];
  status: string;
  /** True when a write waits in the queue because the main checkout is off its base branch. */
  held: boolean;
  /** The project base branch the main checkout must return to; set when held. */
  branch?: string;
}

export type AssignToFactoryFn = (project: Project, task: Pick<TaskSnapshot, "taskId" | "status" | "assignees">, hasOpenRun: boolean) => Promise<AssignResult>;

const REFUSAL_MESSAGE: Record<AssignRefusal, string> = {
  [ASSIGN_REFUSAL.done]: "the task is done",
  [ASSIGN_REFUSAL.alreadyAssigned]: "the task is already assigned to factory",
  [ASSIGN_REFUSAL.openRun]: "the task has an open run",
};

/**
 * Builds the dependency behind POST .../assign-factory. The trigger assignee and ready status come
 * from the project's factory.yml; the assignee is written first so the task becomes triggerable in
 * one step. Both writes go through the shared adapter, so they queue when main is off its base branch.
 */
export function createAssignToFactory(backlogFor: (project: Project, baseBranch: string) => BacklogAdapter): AssignToFactoryFn {
  return async (project, task, hasOpenRun) => {
    const loaded = await loadProject(project.mainPath);
    if (!loaded.enabled) throw new AssignError(ASSIGN_ERROR_CODE.projectUnavailable, "the project's factory.yml could not be loaded");
    const rule = triggerRuleFor(loaded.config);
    const plan = planAssignment(rule, task, hasOpenRun);
    if (!plan.ok) throw new AssignError(plan.refusal, REFUSAL_MESSAGE[plan.refusal]);
    const adapter = backlogFor(project, loaded.config.baseBranch);
    const writes: WriteResult[] = [await adapter.setAssignees(task.taskId, plan.assignees)];
    if (plan.status !== undefined) {
      try {
        writes.push(await adapter.setStatus(task.taskId, plan.status));
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        throw new AssignError(
          ASSIGN_ERROR_CODE.statusNotWritten,
          `the task now has ${rule.assignee} but could not be moved to "${plan.status}" (${reason}); move it there by hand to start a run`,
        );
      }
    }
    const held = writes.some((w) => w.status === "held");
    return {
      assignees: plan.assignees,
      status: plan.status ?? task.status,
      held,
      ...(held ? { branch: loaded.config.baseBranch } : {}),
    };
  };
}
