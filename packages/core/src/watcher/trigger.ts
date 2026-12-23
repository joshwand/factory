import type { TaskSummary } from "../backlog/schemas.js";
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

/** A descendant of a parent that the cascade leaves alone, with the reason shown in the parent's hold message. */
export interface SkippedSubtask {
  id: string;
  status: string;
  reason: string;
}

export interface SubtaskCascadePlan {
  queue: TaskSummary[];
  skipped: SkippedSubtask[];
}

/** Reason texts for subtasks the cascade skips. */
export const SKIP_REASONS = {
  otherAssignee: "assigned to someone else",
  inFlight: "already past the ready status",
  optedOut: "opted out of the feature branch",
} as const;

/**
 * The descendants (direct and nested) of `parent` that factory should assign to the trigger
 * assignee and move to ready when the parent enters ready. Pure.
 *
 * Left out silently: Done subtasks and subtasks that carry the opt-out label (or sit under
 * an opted-out subtask). Left out and reported: subtasks assigned to someone other than the
 * trigger assignee, and subtasks in the active or review status. A subtask already in ready
 * with the trigger assignee is left out silently (it queues through the normal trigger).
 */
export function subtasksToQueue(
  rule: TriggerRule,
  optOutLabel: string,
  reviewStatus: string,
  parent: { id: string },
  allTasks: readonly TaskSummary[],
): SubtaskCascadePlan {
  const childrenOf = new Map<string, TaskSummary[]>();
  for (const t of allTasks) {
    if (!t.parentTaskId) continue;
    const siblings = childrenOf.get(t.parentTaskId) ?? [];
    siblings.push(t);
    childrenOf.set(t.parentTaskId, siblings);
  }
  const plan: SubtaskCascadePlan = { queue: [], skipped: [] };
  const visit = (id: string, seen: Set<string>): void => {
    for (const child of childrenOf.get(id) ?? []) {
      if (seen.has(child.id)) continue;
      seen.add(child.id);
      if (child.labels.includes(optOutLabel)) {
        if (child.status !== rule.doneStatus) plan.skipped.push({ id: child.id, status: child.status, reason: SKIP_REASONS.optedOut });
        continue;
      }
      visit(child.id, seen);
      if (child.status === rule.doneStatus) continue;
      if (child.status === rule.activeStatus || child.status === reviewStatus) {
        // Assigned only to the trigger assignee: factory queued it and is running it.
        if (child.assignees.length > 0 && child.assignees.every((a) => a === rule.assignee)) continue;
        plan.skipped.push({ id: child.id, status: child.status, reason: SKIP_REASONS.inFlight });
      } else if (child.assignees.some((a) => a !== rule.assignee)) {
        plan.skipped.push({ id: child.id, status: child.status, reason: SKIP_REASONS.otherAssignee });
      } else if (!isTriggerable(rule, child)) {
        plan.queue.push(child);
      }
    }
  };
  visit(parent.id, new Set([parent.id]));
  return plan;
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
  /** Direct and nested subtasks factory does not queue (see `subtasksToQueue`), named in the hold message with the reason. */
  leftAlone?: readonly SkippedSubtask[];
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
  const left = ctx.leftAlone ?? [];
  if (open.length > 0) {
    return {
      action: "hold",
      kind: HOLD_KINDS.subtasksOpen,
      message: `Waiting for subtasks to be "${rule.doneStatus}" or archived: ${open.map((s) => `${s.id} (${s.status})`).join(", ")}${
        left.length > 0 ? `. Not queued by factory: ${left.map((s) => `${s.id} (${s.status}, ${s.reason})`).join(", ")}` : ""
      }`,
      details: { subtasks: open, leftAlone: left },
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
