import type { ProjectConfig } from "../config/index.js";

export const HOLD_KINDS = {
  unmetDependencies: "unmet-dependencies",
  mainOffBase: "main-off-base",
  activeWithoutRun: "active-without-run",
  /** A parent task waits for its subtasks to be Done or archived before its feature merge run. */
  subtasksOpen: "subtasks-open",
} as const;

export const WARNING_KINDS = {
  mainOffBase: "main-off-base",
  autoCommit: "auto-commit",
} as const;

export const AUTO_COMMIT_WARNING_MESSAGE =
  "Backlog auto_commit is on; each task edit makes a commit on the main checkout's current branch.";

export interface TriggerRule {
  assignee: string;
  /** Status name a task must be in to be picked up. */
  readyStatus: string;
  activeStatus: string;
  doneStatus: string;
}

export function triggerRuleFor(config: ProjectConfig): TriggerRule {
  return {
    assignee: config.trigger.assignee,
    readyStatus: config.statusMap[config.trigger.status],
    activeStatus: config.statusMap.active,
    doneStatus: config.statusMap.done,
  };
}

export interface TriggerTask {
  id: string;
  status: string;
  assignees: readonly string[];
  dependencies: readonly string[];
}

export interface TriggerContext {
  rule: TriggerRule;
  task: TriggerTask;
  /** Status of any task by id, or undefined when the task is not in the list. */
  statusOf: (taskId: string) => string | undefined;
  /** Subtasks of the task that are neither Done nor archived; empty for a task with the opt-out label or without subtasks. */
  openSubtasks?: readonly { id: string; status: string }[];
  hasOpenRun: boolean;
  hasPriorRun: boolean;
  /**
   * The task newly became triggerable (ready + trigger assignee) in this change:
   * it was absent, or was not in that state in the stored snapshot.
   */
  entered: boolean;
  /** A hold from an earlier evaluation: the task entered ready but could not start yet. */
  pendingHold: boolean;
  mainOnBase: boolean;
  /** Branch the main checkout is on; null when HEAD is detached. */
  mainBranch: string | null;
  baseBranch: string;
}

export type TriggerDecision =
  | { action: "queue" }
  | { action: "none" }
  | { action: "hold"; kind: string; message: string; details: Record<string, unknown> };

/** True when the task has the trigger assignee and sits in the ready status. */
export function isTriggerable(rule: TriggerRule, task: { status: string; assignees: readonly string[] }): boolean {
  return task.status === rule.readyStatus && task.assignees.includes(rule.assignee);
}

export function describeBranch(branch: string | null): string {
  return branch === null ? "a detached HEAD" : `branch "${branch}"`;
}

/**
 * Decides what to do with one task. Pure.
 *
 * A task sitting in ready is started when it has no open run and either it has never
 * had a run, or it newly entered ready with the trigger assignee (`entered`), or an
 * earlier evaluation recorded a hold for it (`pendingHold`: it entered ready but
 * waited on dependencies or the base branch). A task that is merely still in ready
 * after an aborted or blocked run is left alone.
 */
export function decideTrigger(ctx: TriggerContext): TriggerDecision {
  const { rule, task } = ctx;
  if (!task.assignees.includes(rule.assignee)) return { action: "none" };

  if (task.status === rule.activeStatus && !ctx.hasOpenRun) {
    return {
      action: "hold",
      kind: HOLD_KINDS.activeWithoutRun,
      message: `Task is in "${rule.activeStatus}" with ${rule.assignee} but factory has no run for it; it will not be picked up. Move it to "${rule.readyStatus}" to start a run.`,
      details: {},
    };
  }

  if (task.status !== rule.readyStatus || ctx.hasOpenRun) return { action: "none" };
  const open = ctx.openSubtasks ?? [];
  if (open.length > 0) {
    return {
      action: "hold",
      kind: HOLD_KINDS.subtasksOpen,
      message: `Waiting for subtasks to be "${rule.doneStatus}" or archived: ${open.map((s) => `${s.id} (${s.status})`).join(", ")}`,
      details: { subtasks: open },
    };
  }
  if (!(ctx.entered || ctx.pendingHold || !ctx.hasPriorRun)) return { action: "none" };

  if (!ctx.mainOnBase) {
    return {
      action: "hold",
      kind: HOLD_KINDS.mainOffBase,
      message: `Main checkout is on ${describeBranch(ctx.mainBranch)}, not base branch "${ctx.baseBranch}"; no new runs start until it is back on base.`,
      details: { branch: ctx.mainBranch, baseBranch: ctx.baseBranch },
    };
  }

  const unmet = task.dependencies.flatMap((dep) => {
    const status = ctx.statusOf(dep);
    return status === rule.doneStatus ? [] : [{ id: dep, status: status ?? null }];
  });
  if (unmet.length > 0) {
    const list = unmet.map((d) => (d.status === null ? `${d.id} (not found)` : `${d.id} (${d.status})`)).join(", ");
    return {
      action: "hold",
      kind: HOLD_KINDS.unmetDependencies,
      message: `Waiting for dependencies to reach "${rule.doneStatus}": ${list}`,
      details: { dependencies: unmet },
    };
  }

  return { action: "queue" };
}
