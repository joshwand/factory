import type { BacklogAdapter, Project, SubtaskCascade } from "@factory/core";
import type { Logger } from "./logger.js";

export interface SubtaskCascadeOptions {
  project: Project;
  cascade: SubtaskCascade;
  backlogFor: (projectPath: string, baseBranch: string) => BacklogAdapter;
  log: Logger;
}

/**
 * Assigns the trigger assignee to each subtask of a parent that just entered ready, then moves it
 * to the ready status, so each subtask enters the normal trigger. A failed write is logged and
 * the remaining subtasks are still tried; nothing is retried and nothing is thrown.
 */
export async function runSubtaskCascade({ project, cascade, backlogFor, log }: SubtaskCascadeOptions): Promise<void> {
  const adapter = backlogFor(project.mainPath, cascade.baseBranch);
  for (const taskId of cascade.taskIds) {
    try {
      // The plan is from an earlier emission and the writes may be held a long time; re-read so another assignee is never replaced.
      const current = await adapter.getTask(taskId);
      if (current.assignees.some((a) => a !== cascade.assignee) || cascade.leaveAloneStatuses.includes(current.status)) {
        log.info("left a subtask alone because it changed since the cascade was planned", { project: project.slug, parentId: cascade.parentId, taskId });
        continue;
      }
      await adapter.setAssignees(taskId, [cascade.assignee]);
      await adapter.setStatus(taskId, cascade.readyStatus);
    } catch (err) {
      log.warn("could not queue a subtask of a task that entered ready", {
        project: project.slug,
        parentId: cascade.parentId,
        taskId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}
