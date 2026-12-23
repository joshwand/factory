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
  /** The assignee that makes factory pick a task up (factory.yml trigger.assignee); absent when the daemon predates the field. */
  triggerAssignee?: string | null;
  warnings: ProjectWarning[];
  openRuns: { total: number; byState: Record<string, number> };
}

/** The run states the daemon reports as they are (RUN_STATE in packages/core/src/engine/constants.ts). */
export const RUN_STATES = [
  "queued",
  "claimed",
  "worktree",
  "prepare",
  "plan",
  "awaiting-plan",
  "implement",
  "fix",
  "sync",
  "verify",
  "review",
  "evidence",
  "merging",
  "awaiting-human",
  "blocked",
  "aborted",
  "done",
] as const;
export type RunState = (typeof RUN_STATES)[number];

/** Kinds of run status (packages/core/src/engine/constants.ts, RUN_STATUS_KIND). */
export const RUN_STATUS_KINDS = [
  "queued",
  "working",
  "awaiting-plan",
  "question",
  "merge-refused",
  "review-blocks",
  "ready",
  "blocked",
  "aborted",
  "merged",
] as const;
export type RunStatusKind = (typeof RUN_STATUS_KINDS)[number];

/** What the operator sees for a run, mirroring core's RunStatus: one kind and only that kind's fields (times are epoch milliseconds). */
export type RunStatus =
  | { kind: "queued" }
  | { kind: "working"; role: string | null; step: number | null; startedAt: number | null }
  | { kind: "awaiting-plan"; since: number }
  | { kind: "question"; role: string | null; askedAt: number }
  | { kind: "merge-refused"; reason: string; since: number }
  | { kind: "review-blocks"; since: number }
  | { kind: "ready"; since: number }
  | { kind: "blocked"; step: string | null; at: number }
  | { kind: "aborted"; actor: string | null; fromState: string | null }
  | { kind: "merged"; mergedAt: number };

export interface RunSummary {
  id: number;
  projectSlug: string;
  taskId: string;
  runNumber: number;
  /** A RunState; typed wider so a state a newer daemon adds still parses. */
  state: RunState | (string & {});
  outcome: string | null;
  branch: string | null;
  /** The branch the run merges into (a feature branch for a subtask); null before the worktree step stores it, and absent when the daemon predates the field. */
  targetBranch?: string | null;
  /** The feature branch of a parent's own run; null or absent for any other run. */
  featureBranch?: string | null;
  currentStepRole: string | null;
  /** True while the run waits on an unanswered operator question; absent when the daemon predates the field. */
  openQuestion?: boolean;
  /** The questions a reply can answer now (id and text); empty unless the run waits on a question; absent when the daemon predates the field. */
  openQuestions?: { id: number; question: string }[];
  /** 1-based place in the queue for a queued run; null or absent otherwise (absent when the daemon predates the field). */
  queuePosition?: number | null;
  /** What the operator sees for the run; absent when the daemon predates the field. */
  status?: RunStatus;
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

/** Whether a build newer than the running factoryd is on disk (GET /api/factoryd and the `factoryd` stream message). */
export interface BuildStatus {
  pending: boolean;
  detectedAt: number | null;
  /** The global config's restartOnNewBuild. */
  autoRestart: boolean;
  /** A restart onto the newer build has been started. */
  restarting: boolean;
  /** Why the last automatic restart was not done or failed; null when there is no problem. */
  error: string | null;
}

export interface FactorydMessage {
  kind: "factoryd";
  build: BuildStatus;
}

export interface RunMessage {
  kind: "run";
  id: number;
  projectSlug: string;
  taskId: string;
  state: string;
  outcome: string | null;
  updatedAt: number;
  /** The run's status after this change; absent when the daemon predates the field. */
  status?: RunStatus;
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
  /** The run's status after this change; null when the run is gone, absent when the daemon predates the field. */
  runStatus?: RunStatus | null;
}

export interface EventMessage {
  kind: "event";
  id: number;
  runId: number | null;
  projectSlug: string | null;
  taskId: string | null;
}

export interface ChecklistItem {
  index?: number;
  text: string;
  checked?: boolean;
}

export interface TaskDetail {
  description: string | null;
  acceptanceCriteria: ChecklistItem[];
  definitionOfDone: ChecklistItem[];
  references: string[];
}

/** Response of GET /api/projects/:slug/tasks/:taskId. */
export interface TaskResponse {
  project: { id: number; slug: string };
  task: Omit<TaskItem, "hold" | "openRun">;
  detail: TaskDetail | null;
  detailError: string | null;
  hold: TaskHold | null;
  /** The task's subtasks with their status; absent when the daemon predates the field. */
  subtasks?: { id: string; title: string; status: string }[];
  runs: RunSummary[];
}

export interface StepRecord {
  id: number;
  runId: number;
  ordinal: number;
  /** The round the step ran in; absent from payloads of runs stored before rounds existed (round 1). */
  round?: number;
  role: string;
  /** For a fix step: what started its round (a FIX_SOURCE value such as "verify"); null or absent otherwise. */
  fixSource?: string | null;
  state: string;
  startedAt: number | null;
  endedAt: number | null;
  model: string | null;
  sessionId: string | null;
  turns: number | null;
  durationMs: number | null;
  costUsd: number | null;
  exitSubtype: string | null;
  error: string | null;
  /** The session's apiKeySource; "none" is the subscription login. Null or absent when unknown. */
  authSource?: string | null;
  /** Path of the session transcript on the daemon's machine, when one was found. */
  transcriptPath: string | null;
  /** The resume that started this step, with who gave its limits; null or absent for a step no resume started. */
  resume?: ResumeRecord | null;
}

/** A blocked run resumed from its blocked step, with the limits the resumer gave. */
export interface ResumeRecord {
  id: number;
  runId: number;
  /** Role of the step that blocked and was resumed. */
  role: string;
  round: number;
  actor: string;
  /** Turn limit for the resumed step only, or null for the configured limit. */
  turns: number | null;
  /** Wall-clock limit in minutes for the resumed step only, or null for the configured limit. */
  minutes: number | null;
  /** USD added to the run budget, or null. */
  budgetUsd: number | null;
  at: number;
}

export interface DecisionRecord {
  id: number;
  runId: number;
  kind: "approve" | "approve-plan" | "send_back" | "abort";
  comment: string | null;
  at: number;
  /** How long the run had waited for the human when this was decided, in milliseconds; null when it was not waiting. Absent when the daemon predates the field. */
  waitedMs?: number | null;
}

/** A question an agent asked the operator, and the reply once given. */
export interface QuestionRecord {
  id: number;
  stepId: number;
  question: string;
  askedAt: number;
  reply: string | null;
  repliedAt: number | null;
  /** True while a reply can answer this question (the run waits for it). */
  open: boolean;
}

/** Why the merge step refused to advance base. */
export type MergeRefusalReason =
  | "conflict"
  | "tests-failed"
  | "main-not-on-base"
  | "local-changes"
  | "uncommitted-changes"
  | "target-checked-out"
  | "merge-failed";

/** What the merge step saved: a merge, or a refusal that leaves the run awaiting the human. */
export type MergeOutput =
  | { status: "merged"; mergeSha: string; targetBranch?: string; closeSha: string | null; testsRan: boolean; testLog?: string; closeOutProblems?: string[] }
  | { status: "refused"; reason: MergeRefusalReason; detail: string; files?: string[]; testLog?: string };

/** The plan the plan step made, as GET /api/runs/:id returns it. */
export interface PlanDetail {
  specSummary?: string;
  planAnswers?: { question: string; reply: string }[];
  implementationPlan: string;
  verificationPlan: string;
  /** The scenarios of the verification plan. Absent or empty for a plan made before they were returned as a list, whose markdown holds them. */
  scenarios?: PlanScenario[];
  /** The method the plan expects for each acceptance criterion and definition of done item; absent or empty for an older plan. */
  expectedMethods?: PlanExpectedMethod[];
  context: { path: string; why: string }[];
  contextEmptyReason?: string;
  /** The agent's verdict on the task's existing implementation plan. */
  existingPlan: { verdict: "none" | "sufficient" | "insufficient"; reason: string };
  /** Context paths that were not in the run worktree when the plan was made. */
  missingContext: string[];
  /** Context paths the plan named that factory left out (outside the worktree and the run evidence folders), with the reason. Absent when the daemon predates this field. */
  rejectedContext?: { path: string; reason: string }[];
  /** Proposed changes to the task's acceptance criteria, applied when the plan is approved. Absent when the plan proposes none or the daemon predates this field. */
  criteriaChanges?: CriteriaChanges;
  /** Proposed criteria changes that were left out because they did not match the task. */
  criteriaRejected?: RejectedCriterion[];
  /** True when the task differs from what the plan was made from; null when that is unknown. Only set while the run waits for plan approval. */
  taskChanged: boolean | null;
  /** The plan version shown (1 for the first plan; each send back with a comment adds one). Absent when the daemon predates plan versions. */
  version?: number;
  /** Every version of the plan, oldest first, with the comment that asked for it (null for version 1). */
  versions?: PlanVersion[];
}

/** Acceptance criteria a plan proposes to remove (by number and current text) and to add. */
export interface CriteriaChanges {
  remove: { number: number; text: string }[];
  /** Criteria reworded in place: the current text and the new one. */
  amend: { number: number; text: string; newText: string }[];
  add: string[];
}

/** A proposed removal or amendment factory left out because it did not match the task's criteria, with the reason. */
export interface RejectedCriterion {
  number: number;
  text: string;
  newText?: string;
  reason: string;
}

/** One user scenario of a verification plan. */
export interface PlanScenario {
  name: string;
  spec: string;
  steps: string[];
}

/** The method a plan expects to check one acceptance criterion or definition of done item. */
export interface PlanExpectedMethod {
  kind: "ac" | "dod";
  number: number;
  method: "observed" | "test" | "read";
}

/** One version of a run's plan. */
export interface PlanVersion {
  specSummary?: string;
  planAnswers?: { question: string; reply: string }[];
  version: number;
  stepId: number;
  madeAt: number | null;
  comment: string | null;
  implementationPlan: string;
  verificationPlan: string;
  scenarios?: PlanScenario[];
  expectedMethods?: PlanExpectedMethod[];
  criteriaChanges?: CriteriaChanges;
  criteriaRejected?: RejectedCriterion[];
}

/** Response of GET /api/runs/:id. */
export interface RunResponse {
  run: RunSummary;
  /** The finished plan step's output; null when the run has none, absent when the daemon predates the field. */
  plan?: PlanDetail | null;
  /** The latest merge step output; null before any merge attempt, absent when the daemon predates the field. */
  merge?: MergeOutput | null;
  steps: StepRecord[];
  findings: unknown[];
  decisions: DecisionRecord[];
  /** Operator questions the run's agent asked, oldest first. */
  questions?: QuestionRecord[];
  /** Resumes of the run, oldest first; absent when the daemon predates resume. */
  resumes?: ResumeRecord[];
}
