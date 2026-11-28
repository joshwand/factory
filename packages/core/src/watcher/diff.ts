import type { TaskSummary } from "../backlog/schemas.js";

/** What the diff needs to know about a previously stored task. */
export interface StoredTaskState {
  taskId: string;
  title: string;
  status: string;
  assignees: string[];
}

export const TASK_EVENT_KINDS = {
  created: "task.created",
  removed: "task.removed",
  statusChanged: "task.statusChanged",
  assigneeChanged: "task.assigneeChanged",
} as const;

export type TaskChange =
  | { kind: "created"; taskId: string; task: TaskSummary }
  | { kind: "removed"; taskId: string; previous: StoredTaskState }
  | { kind: "statusChanged"; taskId: string; from: string; to: string }
  | { kind: "assigneeChanged"; taskId: string; from: string[]; to: string[] };

function sameAssignees(a: readonly string[], b: readonly string[]): boolean {
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.length === sortedB.length && sortedA.every((v, i) => v === sortedB[i]);
}

/**
 * Diffs a full task list against the stored state, keyed by task id. A title change
 * (which renames the task file) keeps the id and produces no change.
 */
export function diffTasks(previous: readonly StoredTaskState[], next: readonly TaskSummary[]): TaskChange[] {
  const before = new Map(previous.map((t) => [t.taskId, t]));
  const seen = new Set<string>();
  const changes: TaskChange[] = [];
  for (const task of next) {
    seen.add(task.id);
    const old = before.get(task.id);
    if (!old) {
      changes.push({ kind: "created", taskId: task.id, task });
      continue;
    }
    if (old.status !== task.status) {
      changes.push({ kind: "statusChanged", taskId: task.id, from: old.status, to: task.status });
    }
    if (!sameAssignees(old.assignees, task.assignees)) {
      changes.push({ kind: "assigneeChanged", taskId: task.id, from: old.assignees, to: task.assignees });
    }
  }
  for (const old of previous) {
    if (!seen.has(old.taskId)) changes.push({ kind: "removed", taskId: old.taskId, previous: old });
  }
  return changes;
}
