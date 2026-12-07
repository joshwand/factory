import type { TaskDetail } from "../backlog/index.js";

/** Prefix of the branch that collects the subtasks of a parent task: feature/<parent id>. */
export const FEATURE_BRANCH_PREFIX = "feature/";

export const featureBranchName = (parentId: string): string => `${FEATURE_BRANCH_PREFIX}${parentId}`;

export type TaskReader = (taskId: string) => Promise<Pick<TaskDetail, "parentTaskId" | "labels">>;

export interface ResolveTargetOptions {
  taskId: string;
  baseBranch: string;
  /** Label on a parent task that keeps its subtasks on the base branch (exact, case-sensitive match). */
  optOutLabel: string;
  getTask: TaskReader;
}

/**
 * The branch a task's run starts from and merges into: feature/<parent id> when the task has a parent
 * that does not carry the opt-out label, else the base branch. A parent's own target follows the same
 * rule from its own parent, so this is only the first hop.
 */
export async function resolveTargetBranch(options: ResolveTargetOptions): Promise<string> {
  const { taskId, baseBranch, optOutLabel, getTask } = options;
  const parentId = (await getTask(taskId)).parentTaskId;
  if (!parentId) return baseBranch;
  const parent = await getTask(parentId);
  return parent.labels.includes(optOutLabel) ? baseBranch : featureBranchName(parentId);
}
