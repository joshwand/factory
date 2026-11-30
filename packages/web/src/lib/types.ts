/** Shapes returned by factoryd's /api routes and /api/events messages. */

export type WatcherStatus = "running" | "down" | "not-watched";

export interface ProjectWarning {
  projectId: number;
  kind: string;
  message: string;
  updatedAt: number;
}

export interface TaskHold {
  projectId: number;
  taskId: string;
  kind: string;
  message: string;
  details: unknown;
  updatedAt: number;
}

export interface ProjectInfo {
  id: number;
  slug: string;
  mainPath: string;
  enabled: boolean;
  lastError: string | null;
  /** Absent when the daemon predates the field. */
  watcher?: WatcherStatus;
  /** Backlog statuses in config order; empty for a disabled project. Absent when the daemon predates the field. */
  statuses?: string[];
  /** The status that means done (factory.yml statusMap.done), or null. */
  doneStatus?: string | null;
  warnings: ProjectWarning[];
  openRuns: { total: number; byState: Record<string, number> };
}

export interface RunSummary {
  id: number;
  projectSlug: string;
  taskId: string;
  runNumber: number;
  state: string;
  outcome: string | null;
  branch: string | null;
  currentStepRole: string | null;
  createdAt: number;
  updatedAt: number;
  elapsedMs: number;
  costUsd: number;
}

export interface TaskItem {
  projectId: number;
  taskId: string;
  status: string;
  assignees: string[];
  title: string;
  updatedAt: number;
  /** The Backlog task as parsed by the watcher; carries priority and ordinal. */
  raw?: unknown;
  hold: TaskHold | null;
  openRun: RunSummary | null;
}

export interface RunMessage {
  kind: "run";
  id: number;
  projectSlug: string;
  taskId: string;
  state: string;
  outcome: string | null;
  updatedAt: number;
}

export interface StepMessage {
  kind: "step";
  id: number;
  runId: number;
  role: string;
  state: string;
  model: string | null;
  costUsd: number | null;
  endedAt: number | null;
}

export interface EventMessage {
  kind: "event";
  id: number;
  runId: number | null;
  projectSlug: string | null;
  taskId: string | null;
}
