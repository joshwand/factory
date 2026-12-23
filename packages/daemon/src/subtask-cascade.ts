import type { BacklogAdapter, Project, SubtaskCascade } from "@factory/core";
import type { Logger } from "./logger.js";

export interface SubtaskCascadeOptions {
  project: Project;
  cascade: SubtaskCascade;
  backlogFor: (projectPath: string, baseBranch: string) => BacklogAdapter;
  log: Logger;
}

/**
 * Assigns the trigger assignee to each subtask of a parent that just entered ready and moves it
 * to the ready status (one adapter write that re-reads the subtask first), so each subtask enters the normal trigger. A failed write is logged and
 * the remaining subtasks are still tried; nothing is retried and nothing is thrown.
 */
export async function runSubtaskCascade({ project, cascade, backlogFor, log }: SubtaskCascadeOptions): Promise<void> {
  const adapter = backlogFor(project.mainPath, cascade.baseBranch);
  for (const taskId of cascade.taskIds) {
    try {
      // The adapter re-reads the subtask inside the write, so a held replay never overwrites a later edit.
      await adapter.queueSubtask(taskId, { assignee: cascade.assignee, readyStatus: cascade.readyStatus, leaveAloneStatuses: cascade.leaveAloneStatuses });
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
