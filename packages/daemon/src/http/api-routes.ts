import {
  inspectStatements,
  ABORT_ERROR_CODE,
  RESUME_ERROR_CODE,
  ResumeError,
  type Resume,
  type ResumeLimits,
  APPROVE_ERROR_CODE,
  APPROVE_PLAN_ERROR_CODE,
  RUN_PLAN_REVISION_EVENT,
  SEND_BACK_ERROR_CODE,
  SendBackError,
  RESOLVE_CONFLICTS_ERROR_CODE,
  ResolveConflictsError,
  humanWaitMs,
  AbortError,
  ApprovePlanError,
  ApproveError,
  BacklogAdapter,
  ExecTimeoutError,
  type ExecFn,
  MERGED_BRANCH_PARENT,
  type MergeStepOutput,
  type Project,
  type Run,
  type Store,
  ENGINE_EVENT,
  REPLY_ERROR_CODE,
  RUN_STATE,
  ReplyError,
  STEP_ROLE,
  STEP_STATE,
  TERMINAL_RUN_STATES,
  queuePositions,
  diffRun,
  gitRaw,
  loadProject,
  planStepOutputSchema,
  replyableQuestions,
  taskPlanDigest,
  computeRunStatus,
  type RunStatus,
  DEFAULT_RESTART_ON_NEW_BUILD,
} from "@factory/core";
import { existsSync } from "node:fs";
import { STATUS } from "./auth.js";
import { ASSIGN_ERROR_CODE, AssignError, type AssignToFactoryFn } from "../assign.js";
import { type Logger, silentLogger } from "../logger.js";
import { listEvidence, openEvidenceFile, streamEvidence, trustedEvidenceRoot, warnRefusedOnce } from "./evidence.js";
import type { BuildStatus, SseFilter, SseHub } from "./events.js";
import { HttpError, type Router, readJsonBody, readOptionalJsonBody } from "./router.js";
import { type TranscriptFinder, createTranscriptFinder } from "./transcripts.js";

export const API_PREFIX = "/api";
/** Task ids are Backlog.md ids such as TASK-17 or TASK-17.2. */
export const TASK_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*-\d+(\.\d+)*$/;
const RUN_ID_PATTERN = /^[1-9]\d*$/;

/** The base branch a project's runs diff against, or undefined when the project cannot be loaded. */
export type BaseBranchResolver = (project: Project) => Promise<string | undefined>;

/** Reads the base branch from the project's factory.yml, the way the engine loads projects. */
export const resolveBaseBranchFromConfig: BaseBranchResolver = async (project) => {
  const loaded = await loadProject(project.mainPath);
  return loaded.enabled ? loaded.config.baseBranch : undefined;
};

/** Watch state of the project whose main checkout is at the given path. */
export type WatcherStatusFn = (mainPath: string) => "running" | "down" | "not-watched";

/** Backlog statuses (config order) and the done status of the project at the given main path. */
export type ProjectStatusesFn = (mainPath: string) => { statuses: string[]; doneStatus: string | null; triggerAssignee?: string | null };

/** A checklist item of a task's acceptance criteria or definition of done. */
export interface ChecklistItem {
  index?: number | undefined;
  text: string;
  checked?: boolean | undefined;
}

/** The Backlog.md fields the task page shows, read live from the project's main checkout. */
export interface TaskDetail {
  description: string | null;
  acceptanceCriteria: ChecklistItem[];
  definitionOfDone: ChecklistItem[];
  references: string[];
  /** taskPlanDigest of the task as read; the run detail compares it with the digest stored with the plan. Not sent to the browser. */
  planDigest?: string;
}

/** Reads a task's detail; throws when the project cannot load or Backlog cannot show the task. */
export type TaskDetailReader = (project: Project, taskId: string) => Promise<TaskDetail>;

const DETAIL_ERROR_PROJECT = "project could not be loaded";
const DETAIL_ERROR_READ = "task could not be read from Backlog";
const DETAIL_ERROR_TIMEOUT = "task detail timed out";
/** How long the Backlog CLI may take to show one task before it is killed. */
export const TASK_DETAIL_TIMEOUT_MS = 10_000;
const PROJECT_PATH_PLACEHOLDER = "<project>";

/** Thrown by the default reader; its message is safe to show (no paths). */
class TaskDetailError extends Error {}

/** Reads task detail through one BacklogAdapter per main checkout and base branch. */
export function createTaskDetailReader(
  resolveBaseBranch: BaseBranchResolver,
  options: { exec?: ExecFn; timeoutMs?: number } = {},
): TaskDetailReader {
  const timeoutMs = options.timeoutMs ?? TASK_DETAIL_TIMEOUT_MS;
  const adapters = new Map<string, BacklogAdapter>();
  return async (project, taskId) => {
    const baseBranch = await resolveBaseBranch(project).catch(() => undefined);
    if (baseBranch === undefined) throw new TaskDetailError(DETAIL_ERROR_PROJECT);
    const key = `${project.mainPath}\0${baseBranch}`;
    let adapter = adapters.get(key);
    if (!adapter) {
      adapter = new BacklogAdapter({
        projectPath: project.mainPath,
        baseBranch,
        ...(options.exec ? { exec: options.exec } : {}),
      });
      adapters.set(key, adapter);
    }
    const task = await adapter.getTask(taskId, { timeoutMs }).catch((err: unknown) => {
      throw new TaskDetailError(err instanceof ExecTimeoutError ? DETAIL_ERROR_TIMEOUT : DETAIL_ERROR_READ);
    });
    return {
      description: task.description ?? null,
      acceptanceCriteria: task.acceptanceCriteria,
      definitionOfDone: task.definitionOfDone,
      references: task.references,
      planDigest: taskPlanDigest(task),
    };
  };
}

/** Records the operator's reply to a run's open question and resumes the run (RunEngine.reply). */
export type ReplyFn = (runId: number, text: string) => Promise<void>;

/** Aborts a blocked run (RunEngine.abortRun); the actor is recorded as who aborted it. */
export type AbortFn = (runId: number, actor: string) => Promise<void>;

/** Aborts a blocked run and queues a fresh run for its task (RunEngine.retryRun); resolves with the fresh run. */
export type RetryFn = (runId: number, actor: string) => Promise<Run>;

/** Resumes a blocked run from its blocked step (RunEngine.resumeRun) with optional limits; resolves with the resume record. */
export type ResumeFn = (runId: number, actor: string, limits: ResumeLimits) => Promise<Resume>;

/** Approves an awaiting-human run (RunEngine.approveRun); resolves once the run is merging. */
export type ApproveFn = (runId: number, actor: string) => Promise<void>;

/** Approves the plan of an awaiting-plan run (RunEngine.approvePlan); resolves once the run is claimed. */
export type ApprovePlanFn = (runId: number, actor: string) => Promise<void>;

/** Sends back a run waiting for review or for plan approval with the human's comment (RunEngine.sendBack). */
export type SendBackFn = (runId: number, comment: string, actor: string) => Promise<void>;

/** Starts the conflict fix round for a run whose merge was refused for a conflict (RunEngine.resolveMergeConflicts); resolves with the round and what started. */
export type ResolveConflictsFn = (runId: number, comment: string, actor: string) => Promise<{ round: number; outcome: "fix" | "verify" }>;

/** Where each fix round's text came from (see FIX_SOURCE), by round number, read from the run's round-start events (listed newest first, so the first one seen for a round wins). */
function fixSourcesByRound(store: Store, run: Run): Map<number, string> {
  const sources = new Map<number, string>();
  for (const e of store.listEvents({ projectId: run.projectId, taskId: run.taskId })) {
    const p = e.payload as { runId?: number; round?: number; fix?: { source?: string } };
    if (e.kind === ENGINE_EVENT.roundStarted && p.runId === run.id && typeof p.round === "number" && p.fix?.source && !sources.has(p.round)) sources.set(p.round, p.fix.source);
  }
  return sources;
}

/** Recorded as the actor of an abort, retry or approve made from the web app. */
export const WEB_ACTOR = "web";
/** Recorded as the actor of an approve made with `factory approve`. */
export const CLI_ACTOR = "cli";
/** The actors a POST /api/runs/:id/approve body may name; without a body the actor is the web app. */
export const APPROVE_ACTORS: readonly string[] = [WEB_ACTOR, CLI_ACTOR];

/** Largest accepted JSON body for POST routes. */
export const MAX_REPLY_BODY_BYTES = 64 * 1024;

const REPLY_STATUS: Record<string, number> = {
  [REPLY_ERROR_CODE.notFound]: STATUS.notFound,
  [REPLY_ERROR_CODE.emptyReply]: STATUS.badRequest,
  [REPLY_ERROR_CODE.notWaiting]: STATUS.conflict,
  [REPLY_ERROR_CODE.noOpenQuestion]: STATUS.conflict,
  [REPLY_ERROR_CODE.stopping]: STATUS.unavailable,
};

const ABORT_STATUS: Record<string, number> = {
  [ABORT_ERROR_CODE.notFound]: STATUS.notFound,
  [ABORT_ERROR_CODE.notBlocked]: STATUS.conflict,
  [ABORT_ERROR_CODE.stopping]: STATUS.unavailable,
};

const SEND_BACK_STATUS: Record<string, number> = {
  [SEND_BACK_ERROR_CODE.notFound]: STATUS.notFound,
  [SEND_BACK_ERROR_CODE.emptyComment]: STATUS.badRequest,
  [SEND_BACK_ERROR_CODE.notSendable]: STATUS.conflict,
  [SEND_BACK_ERROR_CODE.openQuestion]: STATUS.conflict,
  [SEND_BACK_ERROR_CODE.stopping]: STATUS.unavailable,
};

const RESOLVE_CONFLICTS_STATUS: Record<string, number> = {
  [RESOLVE_CONFLICTS_ERROR_CODE.notFound]: STATUS.notFound,
  [RESOLVE_CONFLICTS_ERROR_CODE.notConflicted]: STATUS.conflict,
  [RESOLVE_CONFLICTS_ERROR_CODE.openQuestion]: STATUS.conflict,
  [RESOLVE_CONFLICTS_ERROR_CODE.busy]: STATUS.conflict,
  [RESOLVE_CONFLICTS_ERROR_CODE.mergeFailed]: STATUS.conflict,
  [RESOLVE_CONFLICTS_ERROR_CODE.stopping]: STATUS.unavailable,
};

const ASSIGN_STATUS: Record<string, number> = {
  [ASSIGN_ERROR_CODE.done]: STATUS.conflict,
  [ASSIGN_ERROR_CODE.alreadyAssigned]: STATUS.conflict,
  [ASSIGN_ERROR_CODE.openRun]: STATUS.conflict,
  [ASSIGN_ERROR_CODE.projectUnavailable]: STATUS.unavailable,
  [ASSIGN_ERROR_CODE.statusNotWritten]: STATUS.internalError,
};

const RESUME_STATUS: Record<string, number> = {
  [RESUME_ERROR_CODE.notFound]: STATUS.notFound,
  [RESUME_ERROR_CODE.notBlocked]: STATUS.conflict,
  [RESUME_ERROR_CODE.notResumable]: STATUS.conflict,
  [RESUME_ERROR_CODE.invalidLimit]: STATUS.badRequest,
  [RESUME_ERROR_CODE.stopping]: STATUS.unavailable,
};

const APPROVE_STATUS: Record<string, number> = {
  [APPROVE_ERROR_CODE.notFound]: STATUS.notFound,
  [APPROVE_ERROR_CODE.notAwaitingHuman]: STATUS.conflict,
  [APPROVE_ERROR_CODE.openQuestion]: STATUS.conflict,
  [APPROVE_ERROR_CODE.stopping]: STATUS.unavailable,
};

const APPROVE_PLAN_STATUS: Record<string, number> = {
  [APPROVE_PLAN_ERROR_CODE.notFound]: STATUS.notFound,
  [APPROVE_PLAN_ERROR_CODE.notAwaitingPlan]: STATUS.conflict,
  [APPROVE_PLAN_ERROR_CODE.stopping]: STATUS.unavailable,
};

export interface ApiDeps {
  store: Store;
  /** FACTORY_HOME; evidence is read from `runs/<id>/evidence` under it. */
  home: string;
  sse: SseHub;
  /** Version of the running factoryd, reported by GET /api/factoryd. */
  version?: string;
  /** Build watcher state for GET /api/factoryd; defaults to no newer build. */
  buildStatus?: () => BuildStatus;
  /** Defaults to "not-watched" for every project. */
  watcherStatus?: WatcherStatusFn;
  /** Defaults to no statuses for every project. */
  projectStatuses?: ProjectStatusesFn;
  /** Whether a project path is listed in the global config. Defaults to true for every path. */
  isProjectConfigured?: (mainPath: string) => boolean;
  resolveBaseBranch?: BaseBranchResolver;
  /** Defaults to reading through core's BacklogAdapter in the project's main checkout. */
  readTaskDetail?: TaskDetailReader;
  /** Defaults to searching Claude Code's projects folder (CLAUDE_CONFIG_DIR or ~/.claude). */
  findTranscript?: TranscriptFinder;
  /** Answers POST /api/runs/:id/reply; without it that route answers 503. */
  reply?: ReplyFn;
  /** Answers POST /api/runs/:id/abort; without it that route answers 503. */
  abort?: AbortFn;
  /** Answers POST /api/runs/:id/retry; without it that route answers 503. */
  retry?: RetryFn;
  /** Answers POST /api/runs/:id/resume; without it that route answers 503. */
  resume?: ResumeFn;
  /** Answers POST /api/runs/:id/approve; without it that route answers 503. */
  approve?: ApproveFn;
  /** Answers POST /api/runs/:id/approve-plan; without it that route answers 503. */
  approvePlan?: ApprovePlanFn;
  /** Answers POST /api/runs/:id/send-back; without it that route answers 503. */
  sendBack?: SendBackFn;
  /** Answers POST /api/runs/:id/resolve-conflicts; without it that route answers 503. */
  resolveConflicts?: ResolveConflictsFn;
  /** Answers POST /api/projects/:slug/tasks/:taskId/assign-factory; without it that route answers 503. */
  assignToFactory?: AssignToFactoryFn;
  now?: () => number;
  /** Receives warnings such as a refused evidence root; defaults to silent. */
  log?: Logger;
}

const HEAD_METHOD = "HEAD";
const BRANCH_REF_PREFIX = "refs/heads/";

/** True when `refs/heads/<branch>` exists in the checkout (exit status of rev-parse, not its output). */
async function branchExists(checkout: string, branch: string): Promise<boolean> {
  const result = await gitRaw(checkout, ["rev-parse", "--verify", "--quiet", `${BRANCH_REF_PREFIX}${branch}`]);
  return result.code === 0;
}

export interface RunSummary {
  id: number;
  projectSlug: string;
  taskId: string;
  runNumber: number;
  state: string;
  outcome: string | null;
  branch: string | null;
  /** The branch the run merges into; null until the worktree step stores it (the base branch then). */
  targetBranch: string | null;
  /** The feature branch of a parent's own (feature merge) run; null for any other run. */
  featureBranch: string | null;
  currentStepRole: string | null;
  /** True while the run waits on an unanswered operator question, so Approve is not offered. */
  openQuestion: boolean;
  /** The questions a reply can answer now (id and text); empty unless the run waits on a question. */
  openQuestions: { id: number; question: string }[];
  /** 1-based place in the queue (1 starts next once limits allow) for a queued run, otherwise null. */
  queuePosition: number | null;
  /** What the operator sees for the run: one kind and only that kind's fields (see core's computeRunStatus). */
  status: RunStatus;
  createdAt: number;
  updatedAt: number;
  elapsedMs: number;
  costUsd: number;
}

function notFound(what: string, id: string): HttpError {
  return new HttpError(STATUS.notFound, "not-found", `${what} ${id} not found`);
}

function projectBySlug(store: Store, slug: string, isConfigured: (mainPath: string) => boolean): Project {
  const project = store.listProjects().find((p) => p.slug === slug && isConfigured(p.mainPath));
  if (!project) throw notFound("project", slug);
  return project;
}

function validTaskId(taskId: string): string {
  if (!TASK_ID_PATTERN.test(taskId)) throw new HttpError(STATUS.badRequest, "invalid-task-id", `invalid task id: ${taskId}`);
  return taskId;
}

/** The actor an approve request names in its optional JSON body; the web app when there is no body. */
function approveActor(body: unknown): string {
  if (body === undefined) return WEB_ACTOR;
  const actor = typeof body === "object" && body !== null ? (body as { actor?: unknown }).actor : undefined;
  if (typeof actor !== "string" || !APPROVE_ACTORS.includes(actor)) {
    throw new HttpError(STATUS.badRequest, "bad-request", `body must be JSON {"actor": ${APPROVE_ACTORS.map((a) => `"${a}"`).join(" | ")}} or empty`);
  }
  return actor;
}

const RESUME_LIMIT_FIELDS = ["turns", "minutes", "budgetUsd"] as const;

/** The actor and limits a resume request names in its optional JSON body; the web app and no limits when there is no body. */
function resumeRequest(body: unknown): { actor: string; limits: ResumeLimits } {
  if (body === undefined) return { actor: WEB_ACTOR, limits: {} };
  const bad = (message: string): HttpError => new HttpError(STATUS.badRequest, "bad-request", message);
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw bad("body must be a JSON object or empty");
  const fields = body as Record<string, unknown>;
  const unknown = Object.keys(fields).filter((k) => k !== "actor" && !(RESUME_LIMIT_FIELDS as readonly string[]).includes(k));
  if (unknown.length > 0) throw bad(`unknown fields: ${unknown.join(", ")}`);
  const actor = fields.actor ?? WEB_ACTOR;
  if (typeof actor !== "string" || !APPROVE_ACTORS.includes(actor)) {
    throw bad(`actor must be ${APPROVE_ACTORS.map((a) => `"${a}"`).join(" or ")}`);
  }
  const limits: ResumeLimits = {};
  for (const field of RESUME_LIMIT_FIELDS) {
    const value = fields[field];
    if (value === undefined || value === null) continue;
    if (typeof value !== "number") throw bad(`${field} must be a number`);
    limits[field] = value;
  }
  return { actor, limits };
}

function validRunId(raw: string): number {
  if (!RUN_ID_PATTERN.test(raw)) throw new HttpError(STATUS.badRequest, "invalid-run-id", `invalid run id: ${raw}`);
  return Number(raw);
}

function isTerminal(run: Run): boolean {
  return TERMINAL_RUN_STATES.includes(run.state);
}

function queuePositionOf(store: Store, run: Run): number | null {
  const positions = queuePositions(store.listOpenRuns(), (r) => store.getTaskSnapshot(r.projectId, r.taskId));
  return positions.get(run.id) ?? null;
}

function summarizeRun(store: Store, run: Run, slug: string, now: number): RunSummary {
  const steps = store.listSteps(run.id);
  const end = isTerminal(run) ? run.updatedAt : now;
  const openQuestions = replyableQuestions(store, run).map((q) => ({ id: q.id, question: q.question }));
  return {
    id: run.id,
    projectSlug: slug,
    taskId: run.taskId,
    runNumber: run.runNumber,
    state: run.state,
    outcome: run.outcome,
    branch: run.branch,
    targetBranch: run.targetBranch,
    featureBranch: run.featureBranch,
    currentStepRole: steps.at(-1)?.role ?? null,
    openQuestion: openQuestions.length > 0,
    openQuestions,
    queuePosition: run.state === RUN_STATE.queued ? queuePositionOf(store, run) : null,
    status: computeRunStatus(store, run),
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
    elapsedMs: Math.max(0, end - run.createdAt),
    costUsd: store.getRunCostUsd(run.id),
  };
}

/** Registers the read-only JSON routes under /api. */
export function registerApiRoutes(router: Router, deps: ApiDeps): void {
  const { store } = deps;
  const now = deps.now ?? Date.now;
  const log = deps.log ?? silentLogger;
  /** Refused evidence roots already logged by this process, as run id and reason pairs. */
  const warnedEvidenceRoots = new Set<string>();
  const watcherStatus = deps.watcherStatus ?? (() => "not-watched" as const);
  const projectStatuses = deps.projectStatuses ?? (() => ({ statuses: [], doneStatus: null, triggerAssignee: null }));
  const isConfigured = deps.isProjectConfigured ?? (() => true);
  const resolveBaseBranch = deps.resolveBaseBranch ?? resolveBaseBranchFromConfig;
  const readTaskDetail = deps.readTaskDetail ?? createTaskDetailReader(resolveBaseBranch);
  const findTranscript = deps.findTranscript ?? createTranscriptFinder();

  /** Task detail, or a short message saying why it is unavailable. */
  const loadDetail = async (project: Project, taskId: string) => {
    try {
      const { planDigest: _planDigest, ...detail } = await readTaskDetail(project, taskId);
      return { detail, detailError: null };
    } catch (err) {
      const message = err instanceof Error && err.message ? err.message : DETAIL_ERROR_READ;
      return { detail: null, detailError: message.replaceAll(project.mainPath, PROJECT_PATH_PLACEHOLDER) };
    }
  };

  const runById = (raw: string): Run => {
    const id = validRunId(raw);
    const run = store.getRun(id);
    if (!run) throw notFound("run", String(id));
    return run;
  };

  router.get(`${API_PREFIX}/factoryd`, () => ({
    version: deps.version ?? null,
    build: deps.buildStatus?.() ?? { pending: false, detectedAt: null, autoRestart: DEFAULT_RESTART_ON_NEW_BUILD, restarting: false, error: null },
  }));

  router.get(`${API_PREFIX}/projects`, () => ({
    projects: store.listProjects().filter((p) => isConfigured(p.mainPath)).map((p) => {
      const open = store.listOpenRuns(p.id);
      const byState: Record<string, number> = {};
      for (const run of open) byState[run.state] = (byState[run.state] ?? 0) + 1;
      return {
        id: p.id,
        slug: p.slug,
        mainPath: p.mainPath,
        enabled: p.enabled,
        lastError: p.lastError,
        ...(p.enabled ? projectStatuses(p.mainPath) : { statuses: [], doneStatus: null, triggerAssignee: null }),
        watcher: p.enabled ? watcherStatus(p.mainPath) : "not-watched",
        warnings: store.listProjectWarnings(p.id),
        openRuns: { total: open.length, byState },
      };
    }),
  }));

  router.get(`${API_PREFIX}/projects/:slug/tasks`, ({ params }) => {
    const project = projectBySlug(store, params.slug!, isConfigured);
    const holds = new Map(store.listTaskHolds(project.id).map((h) => [h.taskId, h]));
    const openRuns = new Map<string, Run>();
    for (const run of store.listOpenRuns(project.id)) openRuns.set(run.taskId, run);
    const at = now();
    return {
      project: { id: project.id, slug: project.slug },
      tasks: store.listTaskSnapshots(project.id).map((t) => {
        const open = openRuns.get(t.taskId);
        return {
          ...t,
          hold: holds.get(t.taskId) ?? null,
          openRun: open ? summarizeRun(store, open, project.slug, at) : null,
        };
      }),
    };
  });

  router.get(`${API_PREFIX}/projects/:slug/tasks/:taskId`, async ({ params }) => {
    const project = projectBySlug(store, params.slug!, isConfigured);
    const taskId = validTaskId(params.taskId!);
    const snapshot = store.getTaskSnapshot(project.id, taskId);
    if (!snapshot) throw notFound("task", `${project.slug}/${taskId}`);
    const at = now();
    const { detail, detailError } = await loadDetail(project, taskId);
    return {
      project: { id: project.id, slug: project.slug },
      task: snapshot,
      detail,
      detailError,
      hold: store.getTaskHold(project.id, taskId) ?? null,
      subtasks: store
        .listTaskSnapshots(project.id)
        .filter((t) => (t.raw as { parentTaskId?: string | null } | null)?.parentTaskId === taskId)
        .map((t) => ({ id: t.taskId, title: t.title, status: t.status })),
      runs: store.listRunsForTask(project.id, taskId).map((r) => summarizeRun(store, r, project.slug, at)),
    };
  });

  router.get(`${API_PREFIX}/runs`, ({ query }) => {
    const slug = query.get("project");
    const state = query.get("state");
    const project = slug === null ? undefined : projectBySlug(store, slug, isConfigured);
    const slugs = new Map(store.listProjects().map((p) => [p.id, p.slug]));
    const at = now();
    return {
      runs: store
        .listRuns({
          ...(project ? { projectId: project.id } : {}),
          ...(state === null ? {} : { state }),
        })
        .map((r) => summarizeRun(store, r, slugs.get(r.projectId) ?? "", at)),
    };
  });

  /** The run's latest finished merge step output, if it has one. */
  const latestMergeOutput = (runId: number): MergeStepOutput | undefined =>
    store.latestStepOutput(runId, STEP_ROLE.merge, STEP_STATE.done) as MergeStepOutput | undefined;

  /** The run's merge output when its latest merge step merged the branch into base. */
  const mergedOutput = (runId: number): Extract<MergeStepOutput, { status: "merged" }> | undefined => {
    const output = latestMergeOutput(runId);
    return output?.status === "merged" ? output : undefined;
  };

  /**
   * The plan a run's plan step made, for the plan view. While the run waits for plan approval it adds
   * `taskChanged`: whether the task differs from what the plan was made from (null when that cannot be told).
   */
  const planDetail = async (run: Run, project: Project | undefined) => {
    const done = store.listSteps(run.id).filter((s) => s.role === STEP_ROLE.plan && s.state === STEP_STATE.done);
    const revisionComments = new Map<number, string>();
    for (const e of store.listEvents({ projectId: run.projectId, taskId: run.taskId })) {
      const p = e.payload as { runId?: number; version?: number; comment?: string };
      if (e.kind === RUN_PLAN_REVISION_EVENT && p.runId === run.id && p.version !== undefined && p.comment !== undefined) revisionComments.set(p.version, p.comment);
    }
    // Version N is the Nth finished plan step; the comment is the send back that asked for it (none for version 1).
    const versions = done.flatMap((step, index) => {
      const output = planStepOutputSchema.safeParse(store.getStepOutput(step.id));
      if (!output.success) return [];
      const version = index + 1;
      return [
        {
          version,
          stepId: step.id,
          madeAt: step.endedAt,
          comment: revisionComments.get(version) ?? null,
          specSummary: output.data.specSummary,
          planAnswers: output.data.planAnswers,
          implementationPlan: output.data.implementationPlan,
          verificationPlan: output.data.verificationPlan,
          scenarios: output.data.scenarios,
          expectedMethods: output.data.expectedMethods,
          criteriaChanges: output.data.criteriaChanges,
          criteriaRejected: output.data.criteriaRejected,
        },
      ];
    });
    const parsed = planStepOutputSchema.safeParse(store.latestStepOutput(run.id, STEP_ROLE.plan, STEP_STATE.done));
    if (!parsed.success) return null;
    const { taskDigest, ...plan } = parsed.data;
    let taskChanged: boolean | null = null;
    if (run.state === RUN_STATE.awaitingPlan && project && taskDigest !== undefined) {
      try {
        const current = (await readTaskDetail(project, run.taskId)).planDigest;
        if (current !== undefined) taskChanged = current !== taskDigest;
      } catch {
        taskChanged = null;
      }
    }
    return { ...plan, taskChanged, version: done.length, versions };
  };

  const runDetail = async (id: number) => {
    const run = store.getRun(id);
    if (!run) throw notFound("run", String(id));
    const project = store.getProject(run.projectId);
    const openIds = new Set(replyableQuestions(store, run).map((q) => q.id));
    const waits = humanWaitMs(store, run);
    const fixSources = fixSourcesByRound(store, run);
    return {
      run: { ...run, ...summarizeRun(store, run, project?.slug ?? "", now()) },
      steps: await Promise.all(
        store.listSteps(id).map(async (step) => ({
          ...step,
          fixSource: step.role === STEP_ROLE.fix ? (fixSources.get(step.round) ?? null) : null,
          transcriptPath: await findTranscript(step.sessionId),
          resume: step.resumeId === null ? null : (store.getResume(step.resumeId) ?? null),
        })),
      ),
      resumes: store.listResumes(id),
      merge: latestMergeOutput(id) ?? null,
      plan: await planDetail(run, project),
      findings: store.listFindings(id),
      evidenceResults: store.listEvidenceResults(id),
      decisions: store.listDecisions(id).map((d) => ({ ...d, waitedMs: waits.get(d.id) ?? null })),
      questions: store.listQuestions(id).map((q) => ({
        id: q.id,
        stepId: q.stepId,
        question: q.question,
        askedAt: q.askedAt,
        reply: q.reply,
        repliedAt: q.repliedAt,
        open: openIds.has(q.id),
      })),
    };
  };

  router.get(`${API_PREFIX}/runs/:id/statements`, ({ params }) => {
    const id = validRunId(params.id!);
    const run = store.getRun(id);
    if (!run) throw notFound("run", String(id));
    return inspectStatements(store.listStatements(id), id, run.round, store.storedStatements(id));
  });

  router.get(`${API_PREFIX}/runs/:id`, ({ params }) => runDetail(validRunId(params.id!)));

  router.post(`${API_PREFIX}/runs/:id/reply`, async ({ req, params }) => {
    const id = validRunId(params.id!);
    const body = await readJsonBody(req, MAX_REPLY_BODY_BYTES);
    const text = typeof body === "object" && body !== null ? (body as { text?: unknown }).text : undefined;
    if (typeof text !== "string") throw new HttpError(STATUS.badRequest, "bad-request", "body must be JSON {\"text\": string}");
    if (!deps.reply) throw new HttpError(STATUS.unavailable, "unavailable", "the run engine is not available");
    try {
      await deps.reply(id, text);
    } catch (err) {
      if (err instanceof ReplyError) throw new HttpError(REPLY_STATUS[err.code] ?? STATUS.internalError, err.code, err.message);
      throw err;
    }
    return runDetail(id);
  });

  /** Runs an abort or retry, mapping the engine's refusals to HTTP errors. */
  const refusable = async <T>(action: () => Promise<T>): Promise<T> => {
    try {
      return await action();
    } catch (err) {
      if (err instanceof AbortError) throw new HttpError(ABORT_STATUS[err.code] ?? STATUS.internalError, err.code, err.message);
      if (err instanceof ResumeError) throw new HttpError(RESUME_STATUS[err.code] ?? STATUS.internalError, err.code, err.message);
      throw err;
    }
  };

  router.post(`${API_PREFIX}/runs/:id/abort`, async ({ params }) => {
    const id = validRunId(params.id!);
    const abort = deps.abort;
    if (!abort) throw new HttpError(STATUS.unavailable, "unavailable", "the run engine is not available");
    await refusable(() => abort(id, WEB_ACTOR));
    return runDetail(id);
  });

  router.post(`${API_PREFIX}/runs/:id/retry`, async ({ params }) => {
    const id = validRunId(params.id!);
    const retry = deps.retry;
    if (!retry) throw new HttpError(STATUS.unavailable, "unavailable", "the run engine is not available");
    const fresh = await refusable(() => retry(id, WEB_ACTOR));
    return { ...(await runDetail(id)), newRunId: fresh.id };
  });

  router.post(`${API_PREFIX}/runs/:id/resume`, async ({ req, params }) => {
    const id = validRunId(params.id!);
    const { actor, limits } = resumeRequest(await readOptionalJsonBody(req, MAX_REPLY_BODY_BYTES));
    const resume = deps.resume;
    if (!resume) throw new HttpError(STATUS.unavailable, "unavailable", "the run engine is not available");
    await refusable(() => resume(id, actor, limits));
    return runDetail(id);
  });

  router.post(`${API_PREFIX}/projects/:slug/tasks/:taskId/assign-factory`, async ({ params }) => {
    const project = projectBySlug(store, params.slug!, isConfigured);
    const taskId = validTaskId(params.taskId!);
    const assign = deps.assignToFactory;
    if (!assign) throw new HttpError(STATUS.unavailable, "unavailable", "the run engine is not available");
    const snapshot = store.getTaskSnapshot(project.id, taskId);
    if (!snapshot) throw notFound("task", `${project.slug}/${taskId}`);
    const hasOpenRun = store.listOpenRuns(project.id).some((r) => r.taskId === taskId);
    try {
      const result = await assign(project, snapshot, hasOpenRun);
      return { taskId, ...result };
    } catch (err) {
      if (err instanceof AssignError) throw new HttpError(ASSIGN_STATUS[err.code] ?? STATUS.internalError, err.code, err.message);
      throw err;
    }
  });

  router.post(`${API_PREFIX}/runs/:id/approve`, async ({ req, params }) => {
    const id = validRunId(params.id!);
    const body = await readOptionalJsonBody(req, MAX_REPLY_BODY_BYTES);
    const actor = approveActor(body);
    const approve = deps.approve;
    if (!approve) throw new HttpError(STATUS.unavailable, "unavailable", "the run engine is not available");
    try {
      await approve(id, actor);
    } catch (err) {
      if (err instanceof ApproveError) throw new HttpError(APPROVE_STATUS[err.code] ?? STATUS.internalError, err.code, err.message);
      throw err;
    }
    return runDetail(id);
  });

  router.post(`${API_PREFIX}/runs/:id/send-back`, async ({ req, params }) => {
    const id = validRunId(params.id!);
    const body = await readJsonBody(req, MAX_REPLY_BODY_BYTES);
    const fields = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as { text?: unknown; actor?: unknown }) : undefined;
    if (typeof fields?.text !== "string") {
      throw new HttpError(STATUS.badRequest, "bad-request", `body must be JSON {"text": string, "actor"?: ${APPROVE_ACTORS.map((a) => `"${a}"`).join(" | ")}}`);
    }
    const actor = approveActor(fields.actor === undefined ? undefined : { actor: fields.actor });
    const sendBack = deps.sendBack;
    if (!sendBack) throw new HttpError(STATUS.unavailable, "unavailable", "the run engine is not available");
    try {
      await sendBack(id, fields.text, actor);
    } catch (err) {
      if (err instanceof SendBackError) throw new HttpError(SEND_BACK_STATUS[err.code] ?? STATUS.internalError, err.code, err.message);
      throw err;
    }
    return runDetail(id);
  });

  router.post(`${API_PREFIX}/runs/:id/resolve-conflicts`, async ({ req, params }) => {
    const id = validRunId(params.id!);
    const body = await readOptionalJsonBody(req, MAX_REPLY_BODY_BYTES);
    const fields = typeof body === "object" && body !== null && !Array.isArray(body) ? (body as { text?: unknown; actor?: unknown }) : undefined;
    if (body !== undefined && (!fields || (fields.text !== undefined && typeof fields.text !== "string"))) {
      throw new HttpError(STATUS.badRequest, "bad-request", `body must be empty or JSON {"text"?: string, "actor"?: ${APPROVE_ACTORS.map((a) => `"${a}"`).join(" | ")}}`);
    }
    const actor = approveActor(fields?.actor === undefined ? undefined : { actor: fields.actor });
    const resolveConflicts = deps.resolveConflicts;
    if (!resolveConflicts) throw new HttpError(STATUS.unavailable, "unavailable", "the run engine is not available");
    let started: { round: number; outcome: "fix" | "verify" };
    try {
      started = await resolveConflicts(id, typeof fields?.text === "string" ? fields.text : "", actor);
    } catch (err) {
      if (err instanceof ResolveConflictsError) throw new HttpError(RESOLVE_CONFLICTS_STATUS[err.code] ?? STATUS.internalError, err.code, err.message);
      throw err;
    }
    return { ...(await runDetail(id)), conflictResolution: started };
  });

  router.post(`${API_PREFIX}/runs/:id/approve-plan`, async ({ req, params }) => {
    const id = validRunId(params.id!);
    const body = await readOptionalJsonBody(req, MAX_REPLY_BODY_BYTES);
    const actor = approveActor(body);
    const approvePlan = deps.approvePlan;
    if (!approvePlan) throw new HttpError(STATUS.unavailable, "unavailable", "the run engine is not available");
    try {
      await approvePlan(id, actor);
    } catch (err) {
      if (err instanceof ApprovePlanError) throw new HttpError(APPROVE_PLAN_STATUS[err.code] ?? STATUS.internalError, err.code, err.message);
      throw err;
    }
    return runDetail(id);
  });

  router.get(`${API_PREFIX}/runs/:id/diff`, async ({ params }) => {
    const run = runById(params.id!);
    const project = store.getProject(run.projectId);
    if (!project) throw notFound("project", String(run.projectId));
    if (!existsSync(project.mainPath)) {
      throw new HttpError(STATUS.conflict, "project-unavailable", `main checkout ${project.mainPath} does not exist`);
    }
    const merged = mergedOutput(run.id);
    const branchPresent = run.branch !== null && (await branchExists(project.mainPath, run.branch));
    if (!branchPresent && merged === undefined) {
      throw new HttpError(STATUS.conflict, "branch-missing", `run ${run.id} has no branch in ${project.mainPath}`);
    }
    const baseBranch = await resolveBaseBranch(project);
    if (baseBranch === undefined) {
      throw new HttpError(STATUS.conflict, "project-unavailable", `project ${project.slug} could not be loaded`);
    }
    const targetBranch = run.targetBranch ?? baseBranch;
    // A run with a fork point diffs from it, so the target branch itself is not read (a merged feature branch may be deleted).
    if (!run.baseSha && !(await branchExists(project.mainPath, targetBranch))) {
      throw new HttpError(STATUS.conflict, "base-branch-missing", `target branch ${targetBranch} not found`);
    }
    const diff = await diffRun({
      mainCheckout: project.mainPath,
      branch: run.branch ?? "",
      targetBranch,
      ...(run.baseSha ? { baseSha: run.baseSha } : {}),
      ...(!branchPresent && merged ? { headCommit: `${merged.mergeSha}${MERGED_BRANCH_PARENT}` } : {}),
    });
    return { mergeBase: diff.mergeBase, files: diff.files, unified: diff.unified };
  });

  router.get(`${API_PREFIX}/runs/:id/evidence`, async ({ params }) => {
    const run = runById(params.id!);
    const check = await trustedEvidenceRoot(deps.home, run.id, log, warnedEvidenceRoots);
    if (check.kind === "trusted") {
      const files = await listEvidence(check.root);
      if (files !== undefined) return { runId: run.id, files };
      warnRefusedOnce(log, warnedEvidenceRoots, run.id, "evidence folder changed while listing");
      return { runId: run.id, files: [], rootRejected: true };
    }
    return check.kind === "rejected" ? { runId: run.id, files: [], rootRejected: true } : { runId: run.id, files: [] };
  });

  router.get(`${API_PREFIX}/runs/:id/evidence/*path`, async ({ req, res, params }) => {
    const run = runById(params.id!);
    const check = await trustedEvidenceRoot(deps.home, run.id, log, warnedEvidenceRoots);
    const file = check.kind === "trusted" ? await openEvidenceFile(check.root, params.path!) : undefined;
    if (!file) throw new HttpError(STATUS.notFound, "not-found", "evidence file not found");
    await streamEvidence(res, file, req.method === HEAD_METHOD);
    return undefined;
  });

  router.get(`${API_PREFIX}/events`, ({ res, query }) => {
    const filter: SseFilter = {};
    const slug = query.get("project");
    if (slug !== null) filter.projectId = projectBySlug(store, slug, isConfigured).id;
    const runParam = query.get("run");
    if (runParam !== null) filter.runId = runById(runParam).id;
    deps.sse.open(res, filter);
    return undefined;
  });
}
