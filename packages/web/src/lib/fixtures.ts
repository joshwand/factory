import type { ProjectInfo, RunStatus, RunSummary, TaskItem } from "./types.js";

/** The status a run in this state would have, for test data. */
export const statusFor = (state: string): RunStatus => {
  if (state === "queued") return { kind: "queued" };
  if (state === "awaiting-plan") return { kind: "awaiting-plan", since: 1_000_000 };
  if (state === "awaiting-human") return { kind: "ready", since: 1_000_000 };
  if (state === "blocked") return { kind: "blocked", step: "implement", at: 1_000_000 };
  if (state === "aborted") return { kind: "aborted", actor: "josh", fromState: "implement" };
  if (state === "done") return { kind: "merged", mergedAt: 1_000_000 };
  return { kind: "working", role: "implement", step: 3, startedAt: 1_000_000 };
};

/** Builders for test data, with overrides. */
export const run = (over: Partial<RunSummary> = {}): RunSummary => ({
  id: 1,
  projectSlug: "alpha",
  taskId: "TASK-1",
  runNumber: 1,
  state: "implement",
  outcome: null,
  branch: "factory/task-1",
  targetBranch: "main",
  featureBranch: null,
  currentStepRole: "implement",
  createdAt: 1_000_000,
  updatedAt: 1_000_000,
  elapsedMs: 0,
  costUsd: 0.5,
  status: statusFor(over.state ?? "implement"),
  ...over,
});

export const task = (over: Partial<TaskItem> = {}): TaskItem => ({
  projectId: 1,
  taskId: "TASK-1",
  status: "In Progress",
  assignees: ["@factory"],
  title: "Do the thing",
  updatedAt: 1_000_000,
  hold: null,
  openRun: null,
  ...over,
});

export const project = (over: Partial<ProjectInfo> = {}): ProjectInfo => ({
  id: 1,
  slug: "alpha",
  mainPath: "/repos/alpha",
  enabled: true,
  lastError: null,
  watcher: "running",
  statuses: ["To Do", "In Progress", "Done"],
  doneStatus: "Done",
  warnings: [],
  openRuns: { total: 0, byState: {} },
  ...over,
});
