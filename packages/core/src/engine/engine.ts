import { AsyncLocalStorage } from "node:async_hooks";
import { mkdir, readFile, rename, stat } from "node:fs/promises";
import path from "node:path";
import type { BacklogAdapter } from "../backlog/adapter.js";
import type { TaskDetail } from "../backlog/schemas.js";
import { DEFAULT_CONCURRENCY_LIMIT, DEFAULT_PROJECT_CONCURRENCY_LIMIT, sameModelName, type Budgets, type Models, type ProjectConfig } from "../config/schema.js";
import { startDevServer, type DevServerHandle } from "../devserver/index.js";
import { git, gitRaw } from "../git/exec.js";
import { addDetachedWorktree, branchExists, finishFeatureBranch, removeDetachedWorktree } from "../git/worktrees.js";
import { featureBranchName, resolveTargetBranch } from "./target-branch.js";
import type { FeatureMergeContext } from "./feature-merge.js";
import { filesWithConflictMarkers, isAncestor, isAncestorOfHead, mergeBaseIntoBranch, mergeHeadSha, mergeInProgress, unmergedPaths, type SyncMergeResult } from "../git/sync.js";
import { buildGuardHook } from "../guard/hook.js";
import { snapshotWorktree, worktreeChanges, type WorktreeSnapshot } from "../guard/worktree-snapshot.js";
import { buildChildEnv } from "../runner/env.js";
import { orderRuns, selectRunsToStart, type ConcurrencyLimits } from "./scheduling.js";
import { checkBacklogUntouched } from "../guard/backlog-check.js";
import {
  commitPaths,
  createRunWorktree,
  findMergeCommit,
  listUncommittedChanges,
  mergeRun,
  removeStaleMergeWorktrees,
  removeRunWorktree,
  type CreateRunWorktreeOptions,
  type RunWorktree,
} from "../git/worktrees.js";
import { discoverMcpServers, selectMcpServers, unusableMcpServersReason } from "../mcp/discovery.js";
import {
  FACTORY_ABORTED_SUBTYPE,
  FACTORY_ENDED_AFTER_OUTPUT_SUBTYPE,
  type McpServerConfig,
  type SDKMessage,
  type SessionLimits,
  type SessionResult,
  type SessionRunInput,
  type SessionRunner,
} from "../runner/types.js";
import type { NewEvidenceResult, NewStatement, Project, Resume, Run, Statement, Step, Store } from "../store/index.js";
import { TERMINAL_RUN_STATES } from "../store/store.js";
import {
  BLOCK_NO_IMPLEMENT_SESSION,
  CONFLICT_MARKER_PATTERN,
  COMMENT_AUTHOR,
  SYNC_SETUP_DIR,
  BASE_TESTS_SETUP_DIR,
  BASE_WORKTREE_DIR,
  BASE_LOG_PREFIX,
  BASE_TESTS_MAX_TURNS,
  BASE_TESTS_WALL_CLOCK_MS,
  RUNS_DIR,
  DEV_SERVER_LOG_FILE,
  ENGINE_EVENT,
  EVIDENCE_FILE,
  FACTORY_LIMIT_REASONS,
  FIRST_ROUND,
  FIX_SOURCE,
  INTERRUPTED_NOTE,
  LIMIT_SUBTYPES,
  MAX_REPORTED_CHANGED_PATHS,
  MAX_LOGGED_SUBMISSION_REASONS,
  MAX_STEP_ATTEMPTS,
  MAX_VERIFY_SUBMISSIONS,
  RESTORED_SUBMISSION_SUBTYPE,
  SUBMISSION_MESSAGE,
  submissionsUsedNote,
  VERIFY_SUBMISSION_OUTCOME,
  VERIFY_SUBMISSION_PATH,
  type VerifySubmissionOutcome,
  NOT_A_TRANSCRIPT,
  ABORT_ERROR_CODE,
  ABORT_WAIT_MS,
  LIVE_ABORT_RUN_STATES,
  liveAbortedComment,
  RUN_PLAN_REVISION_EVENT,
  RUN_SENT_BACK_EVENT,
  SEND_BACK_DECISION_KIND,
  SEND_BACK_ERROR_CODE,
  type SendBackErrorCode,
  RESOLVE_CONFLICTS_ERROR_CODE,
  RUN_CONFLICT_RESOLVE_EVENT,
  OPERATOR_RESOLVE_CONFLICTS_SOURCE,
  OPERATOR_RESOLVE_CONFLICTS_TITLE,
  conflictResolveComment,
  conflictResolveCleanComment,
  type ResolveConflictsErrorCode,
  planSentBackComment,
  sendBackDecisionComment,
  sentBackComment,
  PLAN_BLOCK,
  PLAN_TOOLS,
  planAwaitingComment,
  APPROVE_ERROR_CODE,
  APPROVE_PLAN_DECISION_KIND,
  APPROVE_PLAN_ERROR_CODE,
  BACKLOG_ACTOR,
  RUN_PLAN_APPROVED_EVENT,
  RUN_PLAN_STARTED_EVENT,
  approvePlanDecisionComment,
  approvedPlanText,
  missingContextNotes,
  baseSyncConflictReason,
  planAbortedComment,
  planApprovedComment,
  criteriaNotAppliedComment,
  CRITERIA_BLOCK,
  type ApprovePlanErrorCode,
  AGENT_STEP_ROLES,
  LIMIT_EXIT_NAMES,
  MAX_RESUME_BUDGET_USD,
  MAX_RESUME_MINUTES,
  MAX_RESUME_TURNS,
  RESUME_ERROR_CODE,
  RESUME_STATE_FOR_ROLE,
  RUN_RESUMED_EVENT,
  blockedResumeNote,
  limitResumeNote,
  resumedComment,
  type ResumeErrorCode,
  MERGE_COMMIT_SEARCH_LIMIT,
  FEATURE_UNMERGED_LIST_LIMIT,
  featureBranchComment,
  MERGE_DETAIL,
  MERGE_REFUSAL,
  RUN_APPROVED_EVENT,
  approveDecisionComment,
  closeCommitMessage,
  mergeCommitMessage,
  mergeRefusedComment,
  mergedComment,
  followUpTitle,
  followUpDescription,
  mergedOutcome,
  type ApproveErrorCode,
  REPLY_ERROR_CODE,
  REVIEW_BLOCK,
  ROUND_ONE_EVIDENCE_FILE,
  ROUND_ERROR_CODE,
  ROUND_START_ROLES,
  REVIEW_TOOLS,
  RESUMABLE_RUN_STATES,
  RUN_ABORTED_EVENT,
  RUN_REPLIED_EVENT,
  RUN_RETRIED_EVENT,
  RUN_LABEL_PREFIX,
  RUN_LABEL_READ_TIMEOUT_MS,
  RUN_STATE,
  RUN_STATE_FOR_ROLE,
  SETUP_COMMAND_TIMEOUT_MS,
  testRunLogName,
  STEP_ROLE,
  STEP_STATE,
  STRUCTURED_OUTPUT_FAILURE_SUBTYPE,
  ENDED_AFTER_OUTPUT_NOTE,
  VERIFY_SESSION_NOTE_HEADING,
  endedAfterOutputLog,
  UNKNOWN_SESSION_ID,
  VERIFY_BLOCK,
  VERIFY_STATUS,
  abortDecisionComment,
  abortedComment,
  backlogRevertedComment,
  blockedComment,
  blockedWithQuestionsReason,
  claimComment,
  minutesToMs,
  questionComment,
  replyComment,
  retriedComment,
  roundFolderName,
  replyPrompt,
  type AbortErrorCode,
  type FixSource,
  type ReplyErrorCode,
  type RoundErrorCode,
  type VerifyStatus,
  STATEMENT_AUTHOR,
  STATEMENT_KIND,
  STATEMENT_NEXT,
  statementRole,
  APPROVED_OPEN_TITLE,
  VERDICT_STATUS,
  OPERATOR_SEND_BACK_SOURCE,
  OPERATOR_SEND_BACK_TITLE,
  THREAD_STATUS,
  statementAuthor,
} from "./constants.js";
import type { PageInput } from "./evidence-page.js";
import { renderEvidenceFromStatements } from "./evidence-from-rows.js";
import { checkStatementRows, factoryFixNoteRow, factoryRows, fixVerdictRows, planStepShouldRows, planStepShoulds, reconcileOwnProblems, reviewRows, reviewVerdictRows, shouldRefsOf, shouldRows, verifyRows, walkthroughFromStepVerdicts, type ShouldRefs } from "./statements.js";
import { effectiveStatuses } from "./effective-status.js";
import { replacementIndex } from "./replacements.js";
import { latestFixReplies, openFixProblems, openRedProblems, openThreads, operatorStatements, type ThreadAudience, type ThreadsContext } from "./threads.js";
import {
  buildEvidenceResults,
  checkWalkthrough,
  checkArtifact,
  captureFactoryFiles,
  readCapturedFiles,
  formatEvidenceNotes,
  renderEvidenceMarkdown,
  checkAfterMergeLinesOf,
  type ReviewStanding,
  trustedEvidenceFolder,
  writeEvidenceFile,
} from "./evidence.js";
import {
  buildFixPrompt,
  fixInputParts,
  fixSummarySchema,
  formatFixNotes,
  formatMissingFixNotes,
  readLogTail,
  verifyFailureFixText,
  type FixInput,
  type FixSummary,
} from "./fix.js";
import { hasReplyableQuestion, replyTarget } from "./open-questions.js";
import { buildBaseTestsPrompt, baseTestsReportSchema, classifyFailures, failuresMissingFrom, newFailures, type BaseComparison } from "./base-tests.js";
import type { SaveCheckOptions } from "./check-log.js";
import { createQuestionCollector } from "./operator-question.js";
import { buildPlanPrompt, checkExpectedMethods, missingContextPaths, planOutputSchema, planStepOutputSchema, resolveCriteriaChanges, splitContextEntries, taskPlanDigest, verificationPlanMarkdown, type PlanOutput, type PlanRevision, type PlanStepOutput, type VerificationMethod } from "./plan.js";
import {
  buildFinalSummary,
  passedItemNumbers,
  passedItemNumbersFromStatements,
  runMergeTests,
  type MergeRefusal,
  type MergeStepOutput,
  type WorkSummary,
} from "./merge.js";
import { BlockRun, CommandAborted, evidenceOutputDir, prepareOutputDir, prepareWorktree } from "./prepare.js";
import { conflictFixText, conflictUnresolvedReason, refusedMergeFixText, syncMergeMessage, syncOutputSchema, type SyncOutput } from "./sync.js";
import {
  buildImplementPrompt,
  type ApprovedPlan,
  buildVerifyPrompt,
  devServerRestartedNote,
  formatMissingSummaryNotes,
  formatSummaryNotes,
  implementSummarySchema,
  type ImplementSummary,
} from "./prompt.js";
import { buildReviewPrompt, formatReviewNotes, reviewReportSchema, storedReviewReportSchema, type ReviewReport, type StoredReviewReport } from "./review.js";
import { numberItems, taskItems } from "./task-items.js";
import { checkDriveGuidance } from "./drive-guidance.js";
import { storedVerifyReportSchema, verifyReportSchema, type AgentVerifyReport, type VerifyReport } from "./verify-report.js";
import {
  formatSubmissionAnswer,
  shortReasons,
  validateVerifySubmission,
  type SubmissionAnswer,
  type VerifySubmissionPayload,
} from "./verify-submission.js";
import type { SubmitReportHandler } from "./operator-question.js";
import { findReusableTestRun, isTestRunResult, runConfiguredTests, sha256, snapshotKey, type TestRunResult } from "./test-run.js";

/** Fields attached to a log line. */
export type EngineLogFields = Record<string, unknown>;

/** Where the engine writes run and step transitions; factoryd passes its own logger. */
export interface EngineLogger {
  info(message: string, fields?: EngineLogFields): void;
  warn(message: string, fields?: EngineLogFields): void;
  error(message: string, fields?: EngineLogFields): void;
}

/** Message text of the transition log lines. */
export const ENGINE_LOG = {
  runState: "run state changed",
  stepStarted: "step started",
  stepEnded: "step ended",
  stepFailed: "step failed",
  runBlocked: "run blocked",
  nonSubscriptionCredential: "step session did not use the subscription login",
  verifySubmission: "verify report submission",
} as const;

/** The apiKeySource values a session reports when it runs on the Claude subscription: the CLI login ("none") or a subscription token ("oauth"). Any other value is billed elsewhere. */
export const SUBSCRIPTION_AUTH_SOURCES: readonly string[] = ["none", "oauth"];

/** The slice of the backlog adapter the engine uses. */
export type EngineBacklog = Pick<
  BacklogAdapter,
  "getTask" | "listTasks" | "setStatus" | "addComment" | "appendNotes" | "mergePlan" | "editCriteria" | "checkItems" | "setFinalSummary" | "createTask" | "setLabels"
>;

/** Everything the engine needs to act for one project. */
export interface EngineProject {
  /** Absolute path of the main checkout. */
  path: string;
  config: ProjectConfig;
  /** The backlog folder relative to the repo root (LoadedProject.backlogDir). */
  backlogDir: string;
  backlog: EngineBacklog;
}

export type CreateWorktreeFn = (options: CreateRunWorktreeOptions) => Promise<RunWorktree>;

export interface RunEngineOptions {
  store: Store;
  runner: SessionRunner;
  factoryHome: string;
  factoryVersion: string;
  /** Returns the project's config and backlog access, or undefined when it is no longer available. */
  resolveProject: (project: Project) => Promise<EngineProject | undefined>;
  /** Global budgets and models; a project's own values override them. */
  budgets: Budgets;
  models: Models;
  createWorktree?: CreateWorktreeFn;
  /** Per-command timeout for worktree.setup; defaults to SETUP_COMMAND_TIMEOUT_MS. */
  setupTimeoutMs?: number;
  /** How long factory's run of verify.tests may take; defaults to the per-step minutes budget. */
  testRunTimeoutMs?: number;
  /** How long an abort waits for the run's work to stop after firing its signal; defaults to ABORT_WAIT_MS. */
  abortWaitMs?: number;
  /** Environment the setup commands' allowlist is applied to; defaults to process.env. */
  env?: NodeJS.ProcessEnv;
  /** The port the web app listens on, for the run page link written to task notes; read when the link is built. */
  webPort: () => number;
  /** How long the verify step waits for the dev server to answer; defaults to the dev server module's own timeout. */
  devServerReadyTimeoutMs?: number;
  /** Home folder that holds `.claude.json`, where MCP servers are discovered; defaults to the process's home. */
  homeDir?: string;
  /** The global cap on runs in flight; read at every scheduling pass so a config change applies at once. Defaults to DEFAULT_CONCURRENCY_LIMIT. */
  concurrencyLimit?: () => number;
  /** Called for engine diagnostics that have no other home (such as a failed comment write). */
  log?: (message: string) => void;
  /** Receives one structured line per run state change, step start and step end, and for blocked runs and step errors. */
  logger?: EngineLogger;
}

/**
 * Moves queued runs through claimed, worktree, prepare and implement to awaiting-human. Runs are
 * processed concurrently up to the global and per-project concurrency limits; each run in flight has its
 * own abort signal. Every state change and every step row is written to the store before the work it
 * describes starts.
 */
export class RunEngine {
  private readonly createWorktree: CreateWorktreeFn;
  private loop: Promise<void> | undefined;
  private stopped = true;
  /** Set when kick() is called during a drain, so the drain looks for new work before it ends. */
  private kickPending = false;
  /** Set by stop() and cleared by start(); reply() refuses while it is set. */
  private stopping = false;
  /** Set by start(); the next drain first removes the merge worktrees an earlier process left behind. */
  private sweepPending = false;
  /** The runs being processed now, with the work that processes each. */
  /** Runs whose abort is in progress; the scheduler skips them. */
  private readonly aborting = new Set<number>();
  /** Runs with a resolveMergeConflicts call in progress, so a second call gets `busy`. */
  private readonly resolvingConflicts = new Set<number>();
  private readonly active = new Map<number, { abort: AbortController; done: Promise<void> }>();
  /** Holds the abort controller of the run whose work is executing, so step code finds its own run's signal. */
  private readonly runScope = new AsyncLocalStorage<AbortController>();
  /** Resolves the drain's wait for a change (a run finished or kick() was called). */
  private wake: (() => void) | undefined;
  /** Set by start(); the first scheduling pass resumes every mid-flight run whatever the limits. */
  private resumeAllPending = false;
  /** Set when something that can start a run happened since the drain last looked. */
  private changed = false;

  constructor(private readonly options: RunEngineOptions) {
    this.createWorktree = options.createWorktree ?? createRunWorktree;
  }

  /** The abort controller of the run the calling code is processing; undefined outside a run. */
  private get abort(): AbortController | undefined {
    return this.runScope.getStore();
  }

  /** Allows kick() to process runs. */
  start(): void {
    this.stopped = false;
    this.stopping = false;
    this.sweepPending = true;
    this.resumeAllPending = true;
    this.kick();
  }

  /**
   * Aborts every run in flight and resolves once the loop has ended. Each aborted step is left
   * interrupted and its run is not blocked, so the next start resumes it.
   */
  async stop(): Promise<void> {
    this.stopped = true;
    this.stopping = true;
    for (const { abort } of this.active.values()) abort.abort();
    this.notify();
    await this.loop;
  }

  /** Call when a run was queued (or at startup); begins draining unless a drain is in progress. */
  kick(): void {
    if (this.stopped) return;
    if (this.loop) {
      this.kickPending = true;
      this.notify();
      return;
    }
    this.loop = this.drainUntilQuiet();
  }

  private notify(): void {
    this.changed = true;
    this.wake?.();
  }

  /** Drains again for as long as kick() was called during the previous pass; clears the loop handle with no gap after the last check. */
  private async drainUntilQuiet(): Promise<void> {
    try {
      if (this.sweepPending) {
        this.sweepPending = false;
        await this.removeStaleMergeWorktrees();
      }
      do {
        this.kickPending = false;
        await this.drain();
      } while (this.kickPending && !this.stopped);
    } finally {
      this.kickPending = false;
      this.loop = undefined;
    }
  }

  /**
   * Removes the temporary merge worktrees under the factory home that an interrupted merge left,
   * for every project that resolves. A merge that was cut off is redone from scratch when its run is resumed.
   */
  private async removeStaleMergeWorktrees(): Promise<void> {
    for (const project of this.options.store.listProjects()) {
      try {
        const ctx = await this.options.resolveProject(project);
        if (!ctx) continue;
        await removeStaleMergeWorktrees({ mainCheckout: ctx.path, factoryHome: this.options.factoryHome });
      } catch (err) {
        this.options.log?.(`could not remove leftover merge worktrees of ${project.mainPath}: ${describe(err)}`);
      }
    }
  }

  /** Resolves when the current drain (if any) has finished. */
  idle(): Promise<void> {
    return this.loop ?? Promise.resolve();
  }

  /**
   * Starts runs as the limits allow and waits for the ones in flight, until none is in flight and none
   * can start. A run that finishes or a kick() makes it look again for runs to start.
   */
  async drain(): Promise<void> {
    for (;;) {
      this.changed = false;
      if (!this.stopped) {
        for (const run of await this.startableRuns().catch((err: unknown) => {
          this.options.log?.(`could not schedule runs: ${describe(err)}`);
          return [] as Run[];
        })) {
          if (this.stopped) break;
          this.launch(run);
        }
      }
      if (this.active.size === 0) return;
      if (!this.changed) await new Promise<void>((resolve) => (this.wake = resolve));
      this.wake = undefined;
    }
  }

  /** Starts processing a run in its own abort scope; its completion wakes the drain. */
  private launch(run: Run): void {
    const abort = new AbortController();
    const done = this.runScope
      .run(abort, () => this.process(run))
      .catch((err: unknown) => this.options.log?.(`run ${run.id} ended with an unexpected error: ${describe(err)}`))
      .finally(() => {
        this.active.delete(run.id);
        this.notify();
      });
    this.active.set(run.id, { abort, done });
  }

  /** The limits a scheduling pass applies, with each project's limit read from its factory.yml. */
  private async concurrencyLimits(open: readonly Run[]): Promise<ConcurrencyLimits> {
    const perProject = new Map<number, number>();
    for (const projectId of new Set(open.map((r) => r.projectId))) {
      const project = this.options.store.getProject(projectId);
      try {
        const ctx = project ? await this.options.resolveProject(project) : undefined;
        perProject.set(projectId, ctx?.config.concurrencyLimit ?? DEFAULT_PROJECT_CONCURRENCY_LIMIT);
      } catch {
        perProject.set(projectId, DEFAULT_PROJECT_CONCURRENCY_LIMIT);
      }
    }
    return {
      global: this.options.concurrencyLimit?.() ?? DEFAULT_CONCURRENCY_LIMIT,
      forProject: (projectId) => perProject.get(projectId) ?? DEFAULT_PROJECT_CONCURRENCY_LIMIT,
    };
  }

  private orderedRuns(open: readonly Run[]): Run[] {
    return orderRuns(open, (run) => this.options.store.getTaskSnapshot(run.projectId, run.taskId));
  }

  /** The runs that may start now under the concurrency limits. */
  private async startableRuns(): Promise<Run[]> {
    // The restart override applies to the first pass after start() only, even when that pass finds nothing to start.
    const resumeAll = this.resumeAllPending;
    this.resumeAllPending = false;
    const open = this.options.store.listOpenRuns();
    if (open.length === 0) return [];
    const ordered = this.orderedRuns(open).filter((run) => !this.active.has(run.id) && !this.aborting.has(run.id));
    if (ordered.length === 0) return [];
    const limits = await this.concurrencyLimits(open);
    const perProject = new Map<number, number>();
    for (const id of this.active.keys()) {
      const projectId = this.options.store.getRun(id)?.projectId;
      if (projectId !== undefined) perProject.set(projectId, (perProject.get(projectId) ?? 0) + 1);
    }
    return selectRunsToStart(ordered, perProject, limits, resumeAll);
  }

  /** The run to work on first, ignoring the concurrency limits: see orderRuns for the order. */
  nextRun(): Run | undefined {
    return this.orderedRuns(this.options.store.listOpenRuns()).find((run) => !this.active.has(run.id));
  }

  /** Processes one run to awaiting-human or blocked, ignoring the concurrency limits. Returns it, or null when nothing is runnable. */
  async processNext(): Promise<Run | null> {
    const run = this.nextRun();
    if (!run) return null;
    const abort = new AbortController();
    const done = this.runScope.run(abort, () => this.process(run));
    this.active.set(run.id, { abort, done });
    try {
      await done;
    } finally {
      this.active.delete(run.id);
    }
    return this.options.store.getRun(run.id)!;
  }

  private async process(initial: Run): Promise<void> {
    const { store } = this.options;
    // The run may have been aborted between the scheduling pass that picked it and this start.
    if (TERMINAL_RUN_STATES.includes(store.getRun(initial.id)?.state ?? RUN_STATE.aborted)) return;
    let currentStep: string = STEP_ROLE.worktree;
    const project = store.getProject(initial.projectId);
    try {
      if (!project) throw new BlockRun(`project ${initial.projectId} is not in the store`);
      const ctx = await this.options.resolveProject(project);
      if (!ctx) throw new BlockRun(`project ${project.mainPath} is not available (disabled or invalid config)`);
      this.markInterrupted(initial);

      if (initial.state === RUN_STATE.merging) {
        currentStep = STEP_ROLE.merge;
        await this.merge(initial.id, ctx);
        return;
      }

      // Claim, worktree and prepare belong to the run, not to a round: they only run in round 1.
      const setup = store.getRun(initial.id)!.round === FIRST_ROUND;
      const done = (role: string) => store.listSteps(initial.id).some((s) => s.role === role && s.state === STEP_STATE.done);

      if (setup && !done(STEP_ROLE.worktree)) {
        currentStep = STEP_ROLE.worktree;
        await this.step(initial.id, STEP_ROLE.worktree, RUN_STATE.worktree, async () => {
          if (store.getRun(initial.id)!.worktreePath) return;
          const baseBranch = ctx.config.baseBranch;
          const targetBranch = await resolveTargetBranch({
            taskId: initial.taskId,
            baseBranch,
            optOutLabel: ctx.config.featureBranch.optOutLabel,
            getTask: (id) => ctx.backlog.getTask(id),
          });
          const featureBranch = (await this.isFeatureParent(initial.taskId, ctx)) ? featureBranchName(initial.taskId) : null;
          const wt = await this.createWorktree({
            mainCheckout: ctx.path,
            factoryHome: this.options.factoryHome,
            projectSlug: project.slug,
            taskId: initial.taskId,
            runNumber: initial.runNumber,
            baseBranch,
            targetBranch,
            ...(featureBranch ? { startBranch: featureBranch } : {}),
          });
          store.updateRun(initial.id, { branch: wt.branch, worktreePath: wt.path, baseSha: wt.baseSha, targetBranch, featureBranch });
        });
      }
      if (setup && !done(STEP_ROLE.prepare)) {
        currentStep = STEP_ROLE.prepare;
        await this.step(initial.id, STEP_ROLE.prepare, RUN_STATE.prepare, async () => {
          const run = store.getRun(initial.id)!;
          const result = await prepareWorktree({
            mainCheckout: ctx.path,
            worktreePath: run.worktreePath!,
            factoryHome: this.options.factoryHome,
            runId: initial.id,
            copyFiles: ctx.config.worktree.copyFiles,
            setup: ctx.config.worktree.setup,
            envAllow: ctx.config.worktree.envAllow,
            env: this.options.env,
            commandTimeoutMs: this.options.setupTimeoutMs ?? SETUP_COMMAND_TIMEOUT_MS,
          });
          store.appendEvent({
            projectId: run.projectId,
            taskId: run.taskId,
            kind: ENGINE_EVENT.prepareFinished,
            payload: {
              runId: run.id,
              copied: result.copied,
              commands: result.commands.map((c) => ({ ...c })),
            },
          });
        });
      }
      // A run that was claimed before the plan step existed has no plan step; every other run plans first and then
      // waits for approval (awaiting-plan). The engine only sees such a run again once something outside it has moved the run on.
      // A parent's feature merge run has no plan to approve; it is claimed straight away.
      if (setup && !done(STEP_ROLE.claim) && !store.getRun(initial.id)!.featureBranch) {
        currentStep = STEP_ROLE.plan;
        if (!(await this.plan(initial.id, ctx))) return;
        if (store.getRun(initial.id)!.state === RUN_STATE.plan) {
          await this.parkForPlanApproval(initial.id, ctx);
          return;
        }
      }
      if (setup && !done(STEP_ROLE.claim)) {
        currentStep = STEP_ROLE.claim;
        await this.step(initial.id, STEP_ROLE.claim, RUN_STATE.claimed, async () => {
          await this.writeApprovedPlan(initial.id, ctx);
          await this.writeApprovedCriteria(initial.id, ctx);
          // A task the operator moved to the active status by hand to approve the plan is already claimed.
          if (!(await this.taskIsActive(initial.taskId, ctx))) await ctx.backlog.setStatus(initial.taskId, ctx.config.statusMap.active);
          await ctx.backlog.addComment(
            initial.taskId,
            claimComment(this.options.factoryVersion, initial.id, STEP_ROLE.implement),
            COMMENT_AUTHOR,
          );
        });
      }
      // A plan can be approved long after it was made: bring the branch up to the current base before the first implement session.
      // A run claimed before the plan step existed has no plan and is not synced here.
      if (setup && done(STEP_ROLE.plan) && !store.listSteps(initial.id).some((s) => s.role === STEP_ROLE.implement)) {
        currentStep = STEP_ROLE.baseSync;
        await this.baseSync(initial.id, ctx);
      }
      // A stage can start a new round (startRound); the loop then runs the new round's stages.
      for (;;) {
        const round = store.getRun(initial.id)!.round;
        if (!(await this.runRound(initial.id, ctx, round, (role) => (currentStep = role)))) break;
        if (store.getRun(initial.id)!.round === round) break;
      }
    } catch (err) {
      if (this.abort?.signal.aborted) return;
      const message = err instanceof BlockRun ? err.message : describe(err);
      if (store.getRun(initial.id)?.state === RUN_STATE.merging) {
        await this.failMergeStep(initial.id, message);
        return;
      }
      await this.block(initial.id, currentStep, message, project);
    }
  }

  /**
   * Runs the stages of one round in order, starting from the round's start role and skipping stages the
   * round has finished. Round 1 starts at implement; a later round starts at the role startRound named.
   * Returns false when the run waits for the operator, true when it stopped for another reason (the
   * round ended, or a stage started a new round and this one must not go on).
   */
  private async runRound(runId: number, ctx: EngineProject, round: number, setCurrent: (role: string) => void): Promise<boolean> {
    const { store } = this.options;
    const startRole = this.roundStartRole(store.getRun(runId)!);
    const head: { role: string; run: () => Promise<boolean | void> }[] =
      startRole === STEP_ROLE.implement
        ? [{ role: STEP_ROLE.implement, run: () => this.implement(runId, ctx) }]
        : startRole === STEP_ROLE.fix
          ? [{ role: STEP_ROLE.fix, run: () => this.fix(runId, ctx) }]
          : [];
    const stages: { role: string; run: () => Promise<boolean | void> }[] = [
      ...head,
      { role: STEP_ROLE.sync, run: () => this.sync(runId, ctx) },
      {
        role: STEP_ROLE.verify,
        run: async () => {
          if ((await this.verify(runId, ctx)) === false) return false;
          await this.startVerifyFixRound(runId, ctx);
        },
      },
      {
        role: STEP_ROLE.review,
        run: async () => {
          await this.review(runId, ctx);
          this.startAutomaticFixRound(runId, ctx);
        },
      },
      { role: STEP_ROLE.evidence, run: () => this.runEvidence(runId, ctx) },
    ];
    for (const stage of stages) {
      setCurrent(stage.role);
      if ((await stage.run()) === false) return false;
      if (store.getRun(runId)!.round !== round) return true;
    }
    return true;
  }

  /** The roundStarted event of the run's current round, if it has one. */
  private currentRoundStart(run: Run): { from?: string; fix?: FixInput } | undefined {
    return this.options.store
      .listEvents({ projectId: run.projectId, taskId: run.taskId })
      .filter((e) => {
        const p = e.payload as { runId?: number; round?: number };
        return e.kind === ENGINE_EVENT.roundStarted && p.runId === run.id && p.round === run.round;
      })
      .at(-1)?.payload as { from?: string; fix?: FixInput } | undefined;
  }

  /** The task's direct subtasks that are still listed (archived ones are not). */
  private async subtasksOf(taskId: string, ctx: EngineProject): Promise<{ id: string; title: string; status: string }[]> {
    return (await ctx.backlog.listTasks())
      .filter((t) => t.parentTaskId === taskId)
      .map((t) => ({ id: t.id, title: t.title, status: t.status }));
  }

  /** Whether the task is a parent that gets a feature merge run: it has subtasks and not the opt-out label. */
  private async isFeatureParent(taskId: string, ctx: EngineProject): Promise<boolean> {
    if ((await ctx.backlog.getTask(taskId)).labels.includes(ctx.config.featureBranch.optOutLabel)) return false;
    if ((await this.subtasksOf(taskId, ctx)).length > 0) return true;
    // Archived subtasks are not listed, but the work they merged is still on the feature branch.
    return branchExists(ctx.path, featureBranchName(taskId));
  }

  /** What the sessions of a feature merge run are told about the parent task and its subtasks; undefined for any other run. */
  private async featureContext(run: Run, task: TaskDetail, ctx: EngineProject): Promise<FeatureMergeContext | undefined> {
    if (!run.featureBranch) return undefined;
    return {
      description: task.description,
      acceptanceCriteria: task.acceptanceCriteria.map((c) => c.text),
      subtasks: (await this.subtasksOf(run.taskId, ctx)).map(({ id, title }) => ({ id, title })),
    };
  }

  /** The branch the run starts from and merges into; a run that passed the worktree step with none stored targets base. */
  private targetOf(run: Run, ctx: EngineProject): string {
    return run.targetBranch ?? ctx.config.baseBranch;
  }

  /**
   * The sync step, before each verify: merges the base branch into the run branch in the worktree (see
   * doSync) and keeps the run's diff base at the base tip merged, so diffs and evidence show the run's own
   * changes. A finished sync is not repeated. A conflict starts a fix round with the conflicted files; a
   * restart after the conflict was recorded but before that round started starts it again.
   */
  private async sync(runId: number, ctx: EngineProject): Promise<void> {
    const { store } = this.options;
    const run = store.getRun(runId)!;
    const finished = store.listSteps(runId, run.round).some((s) => s.role === STEP_ROLE.sync && s.state === STEP_STATE.done);
    if (!finished) {
      await this.step(runId, STEP_ROLE.sync, RUN_STATE.sync, async (step) => {
        store.saveStepOutput(step.id, await this.doSync(runId, ctx));
      });
    }
    const output = syncOutputSchema.safeParse(store.latestStepOutput(runId, STEP_ROLE.sync, STEP_STATE.done, run.round));
    if (output.success && output.data.status === "conflict") {
      const text = conflictFixText(this.targetOf(run, ctx), output.data.files, this.targetOf(run, ctx) !== ctx.config.baseBranch);
      this.startRound(runId, STEP_ROLE.fix, { source: FIX_SOURCE.conflict, own: [factoryFixNoteRow(FIX_SOURCE.conflict, text)] });
    }
  }

  /**
   * One sync attempt. In a round started by a conflict fix it first checks the merge is resolved and
   * committed (blocking the run otherwise). Then it merges the current base tip when the branch lacks it,
   * moving the run's diff base to that tip, and reruns the setup commands when the merge (now or in an
   * earlier attempt of this round) brought changes.
   */
  private async doSync(runId: number, ctx: EngineProject): Promise<SyncOutput> {
    const { store } = this.options;
    const run = store.getRun(runId)!;
    const worktreePath = run.worktreePath!;
    const from = run.baseSha!;
    let setup = this.syncMergedInRound(run);
    const afterConflictFix = this.currentRoundStart(run)?.fix?.source === FIX_SOURCE.conflict;
    if (afterConflictFix) {
      await this.checkConflictResolved(run, worktreePath);
      setup = true;
    } else if ((await mergeInProgress(worktreePath)) || (await unmergedPaths(worktreePath)).length > 0) {
      const files = await unmergedPaths(worktreePath);
      return { status: "conflict", from, to: from, files, setupRan: false };
    }
    const merge = await mergeBaseIntoBranch({
      worktreePath,
      targetBranch: this.targetOf(run, ctx),
      message: syncMergeMessage(this.targetOf(run, ctx), run.branch!),
    });
    // An earlier attempt may have made the merge commit and stopped before moving the diff base.
    const diffBaseBehind = merge.status === "unchanged" && merge.baseTip !== from && (await isAncestor(worktreePath, from, merge.baseTip));
    if (merge.status !== "unchanged" || diffBaseBehind) {
      store.transaction(() => {
        store.updateRun(runId, { baseSha: merge.baseTip });
        store.appendEvent({
          projectId: run.projectId,
          taskId: run.taskId,
          kind: ENGINE_EVENT.syncMerged,
          payload: { runId, round: run.round, to: merge.baseTip },
        });
      });
    }
    if (merge.status === "conflict") return { status: "conflict", from, to: merge.baseTip, files: merge.files, setupRan: false };
    if (merge.status === "merged" || diffBaseBehind) setup = true;
    const setupRan = setup && (await this.rerunSetup(run, ctx));
    return {
      status: merge.status,
      from,
      to: merge.baseTip,
      ...(merge.status === "merged" ? { mergeSha: merge.mergeSha } : {}),
      files: [],
      setupRan,
    };
  }

  /** Whether an attempt of this round's sync already merged base (cleanly or into a conflict). */
  private syncMergedInRound(run: Run): boolean {
    return this.options.store
      .listEvents({ projectId: run.projectId, taskId: run.taskId })
      .some((e) => e.kind === ENGINE_EVENT.syncMerged && isEventOfRound(e.payload, run));
  }

  /** Blocks the run unless the merge a conflict fix was asked to resolve is resolved: no merge in progress, no unmerged paths, the base tip committed into HEAD and no conflict markers left. */
  private async checkConflictResolved(run: Run, worktreePath: string): Promise<void> {
    const requested = this.runEvents(run, RUN_CONFLICT_RESOLVE_EVENT).find((e) => isEventOfRound(e.payload, run))?.payload as { files?: string[] } | undefined;
    const previous = syncOutputSchema.safeParse(this.options.store.latestStepOutput(run.id, STEP_ROLE.sync, STEP_STATE.done, run.round - 1));
    const listed = requested?.files ?? (previous.success ? previous.data.files : []);
    const unmerged = await unmergedPaths(worktreePath);
    if ((await mergeInProgress(worktreePath)) || unmerged.length > 0) {
      throw new BlockRun(conflictUnresolvedReason("the merge is still in progress", unmerged.length > 0 ? unmerged : listed));
    }
    if (!(await isAncestorOfHead(worktreePath, run.baseSha!))) {
      throw new BlockRun(conflictUnresolvedReason("the merge commit was not made", listed));
    }
    const marked = await filesWithConflictMarkers(worktreePath, listed, CONFLICT_MARKER_PATTERN);
    if (marked.length > 0) throw new BlockRun(conflictUnresolvedReason("conflict markers remain", marked));
  }

  /** Runs the project's setup commands again after a sync brought in changes; logs go under the run's prepare folder. Returns whether any command ran. */
  private async rerunSetup(run: Run, ctx: EngineProject): Promise<boolean> {
    const commands = ctx.config.worktree.setup;
    if (commands.length === 0) return false;
    await prepareWorktree({
      mainCheckout: ctx.path,
      worktreePath: run.worktreePath!,
      factoryHome: this.options.factoryHome,
      runId: run.id,
      copyFiles: [],
      setup: commands,
      envAllow: ctx.config.worktree.envAllow,
      env: this.options.env,
      commandTimeoutMs: this.options.setupTimeoutMs ?? SETUP_COMMAND_TIMEOUT_MS,
      outputDir: path.join(prepareOutputDir(this.options.factoryHome, run.id), `${SYNC_SETUP_DIR}-round-${run.round}`),
    });
    return true;
  }

  /** The role a run's current round starts from: implement in round 1, otherwise what startRound recorded (verify when none is found). */
  private roundStartRole(run: Run): string {
    if (run.round === FIRST_ROUND) return run.featureBranch ? STEP_ROLE.sync : STEP_ROLE.implement;
    return this.currentRoundStart(run)?.from ?? STEP_ROLE.verify;
  }

  /** Automatic rounds the run started, from a review's blocking flag or a failing test rerun, counted from the stored round-start events so a restart keeps the count. */
  private automaticFixRounds(run: Run): number {
    return this.options.store
      .listEvents({ projectId: run.projectId, taskId: run.taskId })
      .filter((e) => {
        const p = e.payload as { runId?: number; from?: string; fix?: FixInput };
        return e.kind === ENGINE_EVENT.roundStarted && p.runId === run.id && p.from === STEP_ROLE.fix && (p.fix?.source === FIX_SOURCE.review || p.fix?.source === FIX_SOURCE.verify);
      }).length;
  }

  /**
   * After a verify whose test rerun exited non-zero (and had no other problem, which would have blocked):
   * when the base-commit comparison shows failures the branch did not already have, and the round has no
   * review or evidence step yet, starts a fix round with those failures as the text to act on, or blocks
   * the run when no automatic rounds remain. Failures that also fail on base start no round. Recomputed from stored state each time, so
   * a restart between the verify and the round start repeats the decision without repeating a round.
   */
  private async startVerifyFixRound(runId: number, ctx: EngineProject): Promise<void> {
    const { store } = this.options;
    const run = store.getRun(runId)!;
    const command = ctx.config.verify.tests;
    if (command === undefined) return;
    const steps = store.listSteps(runId, run.round);
    if (steps.some((s) => s.role === STEP_ROLE.review || s.role === STEP_ROLE.evidence)) return;
    if (!steps.some((s) => s.role === STEP_ROLE.verify && s.state === STEP_STATE.done)) return;
    const report = storedVerifyReportSchema.safeParse(store.latestStepOutput(runId, STEP_ROLE.verify, STEP_STATE.done, run.round));
    const testRun = report.success ? report.data.testRun : undefined;
    if (!testRun || testRun.exitCode === 0 || testRun.command.trim() !== command.trim()) return;
    const comparison = store.latestStepOutput(runId, STEP_ROLE.baseTests, STEP_STATE.done, run.round) as BaseComparison | undefined;
    const newlyFailing = comparison ? newFailures(comparison.entries) : [];
    if (newlyFailing.length === 0) return;
    const rounds = this.automaticFixRounds(run);
    if (rounds >= ctx.config.review.maxFixRounds) {
      const reason = VERIFY_BLOCK.testsStillFail(testRun.command, testRun.exitCode, rounds, newlyFailing);
      // The verify step ends failed, like any verify block, so resuming the run reruns it instead of reading the same report again.
      const verifyStep = steps.filter((s) => s.role === STEP_ROLE.verify && s.state === STEP_STATE.done).at(-1)!;
      store.updateStep(verifyStep.id, { state: STEP_STATE.failed, error: reason });
      throw new BlockRun(reason);
    }
    const logPath = path.join(evidenceOutputDir(this.options.factoryHome, runId, run.round), testRun.transcript);
    const logTail = testRun.excerpt?.trim() ? undefined : await readLogTail(logPath);
    const text = verifyFailureFixText({ command: testRun.command, exitCode: testRun.exitCode, failingTests: newlyFailing, excerpt: testRun.excerpt, logTail, logPath });
    this.startRound(runId, STEP_ROLE.fix, { source: FIX_SOURCE.verify, own: [factoryFixNoteRow(FIX_SOURCE.verify, text)] });
  }

  /** The review saved on the newest finished review step of the run's round, when it is there and valid. */
  private roundReview(runId: number, round: number): StoredReviewReport | undefined {
    const parsed = storedReviewReportSchema.safeParse(this.options.store.latestStepOutput(runId, STEP_ROLE.review, STEP_STATE.done, round));
    return parsed.success ? parsed.data : undefined;
  }

  /**
   * The statements the review's own judgement rests on: every statement except the problems that factory and
   * verify write themselves, which are left out: they are reconciled by the evidence step after the review, so one from an earlier
   * round may be stale when the review ends and must not start a round or word the notes.
   */
  private reviewStatements(runId: number): Statement[] {
    const ownRoles: readonly string[] = [STATEMENT_AUTHOR.factory, STATEMENT_AUTHOR.verify];
    return this.options.store.listStatements(runId).filter((s) => !(s.kind === STATEMENT_KIND.problem && ownRoles.includes(statementRole(s.author))));
  }

  /**
   * Whether the review blocks merging: an open red problem the review raised exists, whoever it is
   * addressed to. The operator's approval closes a thread, so a run sent back after a refused merge does not
   * count it; the merge message passes `ignoreApproval` so that it still says the review blocked. A review
   * stored before `next` existed carries its own `blocking` flag, which is used instead.
   */
  private reviewBlocks(runId: number, round: number, report: StoredReviewReport, options: { ignoreApproval?: boolean } = {}): boolean {
    if (report.blocking !== undefined) return report.blocking;
    const rows = this.reviewStatements(runId).filter((s) => !options.ignoreApproval || s.status !== THREAD_STATUS.approvedWhileOpen);
    return openRedProblems(rows, round).length > 0;
  }

  /**
   * After a review: when an open red problem is addressed to fix, the round has no evidence step yet and the
   * project allows more automatic rounds than the run has used, starts a fix round with the open problems
   * addressed to fix as its input. A red problem addressed to the operator, to verify or for later starts
   * nothing. A review stored before `next` existed starts a round from its `blocking` flag, with the review
   * text as the comment. Recomputed from stored state each time, so a restart between the review and the
   * round start repeats the decision without repeating a round.
   */
  private startAutomaticFixRound(runId: number, ctx: EngineProject): void {
    const { store } = this.options;
    const run = store.getRun(runId)!;
    if (store.listSteps(runId, run.round).some((s) => s.role === STEP_ROLE.evidence)) return;
    const review = this.roundReview(runId, run.round);
    if (!review) return;
    if (this.automaticFixRounds(run) >= ctx.config.review.maxFixRounds) return;
    if (review.blocking !== undefined) {
      if (review.blocking) this.startRound(runId, STEP_ROLE.fix, { source: FIX_SOURCE.review, comment: review.review });
      return;
    }
    const statements = this.reviewStatements(runId);
    if (!openRedProblems(statements, run.round).some((p) => p.next === STATEMENT_NEXT.fix)) return;
    this.startRound(runId, STEP_ROLE.fix, { source: FIX_SOURCE.review, statementIds: openFixProblems(statements, run.round).map((p) => p.ref) });
  }

  /**
   * Starts a new round of an open run from the given step role (see ROUND_START_ROLES): the run's round
   * goes up by one, the run takes that role's state and the engine is kicked, so the new round runs that
   * step and every step after it. Earlier rounds' steps and evidence are kept. The run must not be
   * queued, blocked, finished, waiting on a question, or have a step running. Used by the fix loop and
   * by send-back and merge-time reruns. A round that starts from `fix` needs its source (`fix`) and at least
   * one statement (by ref), statement of its own (`own`, written at the new round) or comment; the step
   * resumes the implement session with them. Returns the new round number. Throws RoundError.
   */
  startRound(runId: number, from: string, fix?: StartFixRound): number {
    const { store } = this.options;
    if (this.stopping) throw new RoundError(ROUND_ERROR_CODE.stopping, "the engine is shutting down");
    if (!ROUND_START_ROLES.includes(from)) {
      throw new RoundError(ROUND_ERROR_CODE.badRole, `a round cannot start from ${from}; use one of: ${ROUND_START_ROLES.join(", ")}`);
    }
    if (from === STEP_ROLE.fix && (!fix || ((fix.statementIds?.length ?? 0) === 0 && (fix.own?.length ?? 0) === 0 && (fix.comment ?? "").trim().length === 0))) {
      throw new RoundError(ROUND_ERROR_CODE.missingFixInput, "a fix round needs at least one statement or a comment for the fix step to act on, and its source");
    }
    const run = store.getRun(runId);
    if (!run) throw new RoundError(ROUND_ERROR_CODE.notFound, `run ${runId} does not exist`);
    const midFlight = RESUMABLE_RUN_STATES.includes(run.state) && run.state !== RUN_STATE.merging;
    if (run.state !== RUN_STATE.awaitingHuman && !midFlight) {
      throw new RoundError(ROUND_ERROR_CODE.notStartable, `run ${runId} is ${run.state}; a round can only start from a running or awaiting-human run`);
    }
    const round = store.transaction(() => {
      if (store.listSteps(runId).some((s) => s.state === STEP_STATE.running)) {
        throw new RoundError(ROUND_ERROR_CODE.notStartable, `run ${runId} has a step running`);
      }
      if (store.openQuestions(runId).length > 0) {
        throw new RoundError(ROUND_ERROR_CODE.notStartable, `run ${runId} has an open question`);
      }
      const next = run.round + 1;
      store.updateRun(runId, { round: next });
      let input: FixInput | undefined;
      if (from === STEP_ROLE.fix && fix) {
        const ownRefs = fix.own && fix.own.length > 0 ? store.addStatements(runId, null, next, fix.own).map((s) => s.ref) : [];
        const comment = fix.comment?.trim();
        input = { source: fix.source, statements: [...(fix.statementIds ?? []), ...ownRefs], ...(comment ? { comment } : {}) };
      }
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: ENGINE_EVENT.roundStarted,
        payload: { runId, round: next, from, ...(input ? { fix: input } : {}) },
      });
      this.setRunState(runId, RUN_STATE_FOR_ROLE[from]!);
      return next;
    });
    this.kick();
    return round;
  }

  /** Turns steps left running by a stopped process into interrupted steps. */
  private markInterrupted(run: Run): void {
    const { store } = this.options;
    for (const s of store.listSteps(run.id)) {
      if (s.state === STEP_STATE.running) {
        store.updateStep(s.id, { state: STEP_STATE.interrupted, endedAt: Date.now() });
      }
    }
  }

  /** Persists the run state and a running step row, then runs fn and records the outcome. */
  private async step<T>(
    runId: number,
    role: string,
    runState: string,
    fn: (step: Step) => Promise<T>,
    endState: (result: T) => string = () => STEP_STATE.done,
    record?: (result: T, step: Step) => void,
  ): Promise<T> {
    const { store } = this.options;
    if (this.abort?.signal.aborted) throw new EngineAborted();
    const step = store.transaction(() => {
      this.setRunState(runId, runState);
      const resume = this.pendingResumeFor(runId, role);
      const created = store.createStep({ runId, role, state: STEP_STATE.running, startedAt: Date.now() });
      if (!resume) return created;
      store.updateStep(created.id, { resumeId: resume.id });
      return store.getStep(created.id)!;
    });
    const logger = this.options.logger;
    const logStep = (level: "info" | "error", message: string): void => {
      const run = store.getRun(runId)!;
      logger?.[level](message, this.stepFields(run, store.getStep(step.id)!));
    };
    logStep("info", ENGINE_LOG.stepStarted);
    try {
      const result = await fn(step);
      const state = endState(result);
      // The statement rows of a finished step commit with its done state, so a step is never done without them.
      store.transaction(() => {
        store.updateStep(step.id, { state, endedAt: Date.now() });
        if (state === STEP_STATE.done) record?.(result, step);
      });
      logStep("info", ENGINE_LOG.stepEnded);
      return result;
    } catch (err) {
      if (err instanceof EngineAborted || this.abort?.signal.aborted) {
        store.updateStep(step.id, { state: STEP_STATE.interrupted, endedAt: Date.now() });
        logStep("info", ENGINE_LOG.stepEnded);
      } else {
        store.updateStep(step.id, { state: STEP_STATE.failed, endedAt: Date.now(), error: describe(err) });
        logStep("error", ENGINE_LOG.stepFailed);
      }
      throw err;
    }
  }

  /** The identifying fields every transition line carries: project, task ID and run ID. */
  private runFields(run: Run): EngineLogFields {
    return { project: this.options.store.getProject(run.projectId)?.slug ?? run.projectId, taskId: run.taskId, runId: run.id };
  }

  /**
   * An onMessage callback for a step's session: on the session's init message, logs a warn when its
   * apiKeySource is not the subscription login. Fires at most once per step; a logging failure is swallowed
   * so it cannot change the step's outcome.
   */
  private credentialWatcher(step: Step): (message: SDKMessage) => void {
    let warned = false;
    return (message) => {
      if (warned || message.type !== "system" || message.subtype !== "init") return;
      const authSource = message.apiKeySource;
      if (typeof authSource !== "string" || SUBSCRIPTION_AUTH_SOURCES.includes(authSource)) return;
      warned = true;
      try {
        const { store } = this.options;
        const run = store.getRun(step.runId)!;
        this.options.logger?.warn(ENGINE_LOG.nonSubscriptionCredential, {
          ...this.stepFields(run, store.getStep(step.id)!),
          authSource,
        });
      } catch {
        // Logging must never fail the session.
      }
    };
  }

  /** The step's fields for a log line; session, model, turns and cost appear once the step row has them. */
  private stepFields(run: Run, step: Step): EngineLogFields {
    const fields: EngineLogFields = { ...this.runFields(run), step: step.role, stepId: step.id, state: step.state };
    if (step.sessionId !== null) fields.sessionId = step.sessionId;
    if (step.model !== null) fields.model = step.model;
    if (step.turns !== null) fields.turns = step.turns;
    if (step.costUsd !== null) fields.costUsd = step.costUsd;
    if (step.durationMs !== null) fields.durationMs = step.durationMs;
    if (step.startedAt !== null && step.endedAt !== null) fields.elapsedMs = step.endedAt - step.startedAt;
    if (step.error !== null) fields.error = step.error;
    return fields;
  }

  private setRunState(runId: number, state: string): void {
    const { store } = this.options;
    const run = store.getRun(runId)!;
    if (run.state === state) return;
    this.options.logger?.info(ENGINE_LOG.runState, { ...this.runFields(run), from: run.state, to: state });
    store.transaction(() => {
      store.updateRun(runId, { state });
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: ENGINE_EVENT.stateChanged,
        payload: { runId, from: run.state, to: state },
      });
    });
  }

  /**
   * Runs or resumes the plan step: a read-only session in the run worktree on the plan model that returns the
   * implementation plan, the verification plan, the context list and its verdict on the task's existing plan.
   * Factory stores that output with the context paths that are missing from the worktree. The session can ask
   * the operator a question. Returns true when the step has finished, false when the run waits for a reply.
   */
  private async plan(runId: number, ctx: EngineProject): Promise<boolean> {
    const { store } = this.options;
    return this.runAskableStep<PlanOutput>(runId, ctx, {
      role: STEP_ROLE.plan,
      runState: RUN_STATE.plan,
      session: async (step, s) => {
        const run = store.getRun(runId)!;
        if (!this.runEvent(run, RUN_PLAN_STARTED_EVENT)) {
          store.appendEvent({
            projectId: run.projectId,
            taskId: run.taskId,
            kind: RUN_PLAN_STARTED_EVENT,
            payload: { runId, taskActive: await this.taskIsActive(run.taskId, ctx) },
          });
        }
        const models = ctx.config.models ?? this.options.models;
        const model = models.plan ?? models.implement;
        store.updateStep(step.id, { model });
        const worktreePath = run.worktreePath!;
        const result = await this.runAgentStep(step, {
          taskId: run.taskId,
          role: STEP_ROLE.plan,
          title: s.task.title,
          prompt: s.composePrompt((resumeNote) => buildPlanPrompt(s.task, ctx.config.verify.liveCheckUsd, resumeNote, this.pendingPlanRevision(run))),
          cwd: worktreePath,
          model,
          resumeSessionId: s.resumeSessionId,
          extraEnvAllow: ctx.config.worktree.envAllow,
          outputSchema: planOutputSchema,
          preToolUseHooks: [buildGuardHook({ worktreePath, backlogDir: ctx.backlogDir })],
          tools: [...PLAN_TOOLS],
          limits: s.limits,
        });
        if (result.kind === "result") {
          const output = result.result.output;
          if (output?.ok !== true) throw new BlockRun(PLAN_BLOCK.noPlan(output && !output.ok ? output.message : undefined));
          const { valid, rejected } = splitContextEntries(output.value.context, this.options.factoryHome);
          if (rejected.length > 0) {
            this.options.log?.(`plan of run ${runId} named context paths that were left out: ${rejected.map((r) => `${r.path} (${r.reason})`).join("; ")}`);
          }
          const missingContext = await missingContextPaths(
            worktreePath,
            valid.map((c) => c.path),
            this.options.factoryHome,
          );
          const criteria = resolveCriteriaChanges(output.value.criteriaChanges, numberItems("ac", s.task.acceptanceCriteria));
          for (const r of criteria.rejected) {
            this.options.log?.(`plan of run ${runId} proposed a change to criterion ${r.number} that was left out: ${r.reason}`);
          }
          const { criteriaChanges: _proposed, ...rest } = output.value;
          // The plan numbers criteria as they will be after its changes: the kept and amended ones, then the added ones.
          const acCount = s.task.acceptanceCriteria.length - criteria.remove.length + criteria.add.length;
          const methods = checkExpectedMethods(rest.expectedMethods ?? [], { ac: acCount, dod: s.task.definitionOfDone.length });
          for (const d of methods.dropped) {
            this.options.log?.(`plan of run ${runId} named a method for ${d.method.kind} ${d.method.number} that was left out: ${d.reason}`);
          }
          if (methods.missing.length > 0) this.options.log?.(`plan of run ${runId} named no expected method for ${methods.missing.join(", ")}`);
          const planSteps = new Set(store.listSteps(runId).filter(s => s.role === STEP_ROLE.plan).map(s => s.id));
          const planAnswers = store.listQuestions(runId).flatMap(q =>
            planSteps.has(q.stepId) && q.reply !== null ? [{ question: q.question, reply: q.reply }] : []);
          const stored: PlanStepOutput = {
            ...(planAnswers.length ? { planAnswers } : {}),
            ...rest,
            scenarios: rest.scenarios ?? [],
            expectedMethods: methods.kept,
            context: valid,
            rejectedContext: rejected,
            missingContext,
            taskDigest: taskPlanDigest(s.task),
            ...(criteria.remove.length > 0 || criteria.amend.length > 0 || criteria.add.length > 0
              ? { criteriaChanges: { remove: criteria.remove, amend: criteria.amend, add: criteria.add } }
              : {}),
            criteriaRejected: criteria.rejected,
          };
          store.saveStepOutput(step.id, stored);
        }
        return result;
      },
    });
  }

  /** Puts a planned run in awaiting-plan and comments on the task that the plan waits for approval. A failed comment is logged. */
  private async parkForPlanApproval(runId: number, ctx: EngineProject): Promise<void> {
    this.setRunState(runId, RUN_STATE.awaitingPlan);
    const run = this.options.store.getRun(runId)!;
    try {
      await ctx.backlog.addComment(run.taskId, planAwaitingComment(runId), COMMENT_AUTHOR);
    } catch (err) {
      this.options.log?.(`could not comment the waiting plan on ${run.taskId} for run ${runId}: ${describe(err)}`);
    }
    // The operator may have moved the task to the active status while the plan was being made; that move approves the plan.
    // A task that was already active when planning began (a retried run) does not approve it.
    const activeAtStart = this.runEvent(run, RUN_PLAN_STARTED_EVENT)?.payload.taskActive === true;
    if (!activeAtStart && (await this.taskIsActive(run.taskId, ctx))) {
      try {
        await this.approvePlan(runId, BACKLOG_ACTOR);
      } catch (err) {
        this.options.log?.(`could not approve the plan of run ${runId} for the task moved by hand: ${describe(err)}`);
      }
    }
  }

  /** Whether the task is in the active status; false when it cannot be read. */
  private async taskIsActive(taskId: string, ctx: EngineProject): Promise<boolean> {
    try {
      return (await ctx.backlog.getTask(taskId)).status === ctx.config.statusMap.active;
    } catch (err) {
      this.options.log?.(`could not read the status of ${taskId}: ${describe(err)}`);
      return false;
    }
  }

  /** Moves a task waiting for review back to the active status when a fix step begins; any other status is left alone and failures are logged. */
  private async reactivateForFix(taskId: string, ctx: EngineProject): Promise<void> {
    try {
      const { statusMap } = ctx.config;
      if ((await ctx.backlog.getTask(taskId)).status === statusMap.review) await ctx.backlog.setStatus(taskId, statusMap.active);
    } catch (err) {
      this.options.log?.(`could not move ${taskId} back to the active status for the fix step: ${describe(err)}`);
    }
  }

  /**
   * Writes the approved plan into the task's Implementation Plan in the run's own marked section. Rewriting it after
   * a crash replaces that section. A write the backlog adapter holds (main checkout off base) is replayed with its other held writes.
   * A failed write throws, which blocks the run; resuming it writes the plan again.
   */
  private async writeApprovedPlan(runId: number, ctx: EngineProject): Promise<void> {
    const { store } = this.options;
    const plan = planStepOutputSchema.safeParse(store.latestStepOutput(runId, STEP_ROLE.plan, STEP_STATE.done));
    if (!plan.success) return;
    const run = store.getRun(runId)!;
    await ctx.backlog.mergePlan(run.taskId, runId, approvedPlanText(plan.data.implementationPlan, verificationPlanMarkdown(plan.data)));
  }

  /**
   * Applies the acceptance criteria changes of the approved plan to the task and commits the task file on the main checkout's
   * base branch, so the criteria are the task's definition for every later step and for the run branch's next sync. The proposal is
   * checked against the task's current criteria first (read from the main checkout, so operator edits made since the plan are kept);
   * a change that no longer fits is left out and the task gets a comment saying so. Applying it again after a crash changes
   * nothing. A failed write blocks the run, as does a write the adapter holds (main checkout off its base branch): the criteria would still be the old ones
   * and the item numbers checked at close would not match. Resuming the run applies the changes.
   */
  private async writeApprovedCriteria(runId: number, ctx: EngineProject): Promise<void> {
    const { store } = this.options;
    const plan = planStepOutputSchema.safeParse(store.latestStepOutput(runId, STEP_ROLE.plan, STEP_STATE.done));
    if (!plan.success || !plan.data.criteriaChanges) return;
    const run = store.getRun(runId)!;
    const task = await ctx.backlog.getTask(run.taskId);
    const resolved = resolveCriteriaChanges(plan.data.criteriaChanges, numberItems("ac", task.acceptanceCriteria));
    const written = await ctx.backlog.editCriteria(run.taskId, { remove: resolved.remove, amend: resolved.amend, add: resolved.add });
    if (written.status === "held") throw new BlockRun(CRITERIA_BLOCK.held(written.branch));
    if (resolved.rejected.length > 0) {
      this.options.log?.(`criteria changes of run ${runId} left out on ${run.taskId}: ${resolved.rejected.map((r) => `${r.number} (${r.reason})`).join("; ")}`);
      await ctx.backlog.addComment(run.taskId, criteriaNotAppliedComment(runId, resolved.rejected), COMMENT_AUTHOR);
    }
  }

  /**
   * The sync step before the first implement: merges the base branch into the run branch the way the sync before
   * verify does. The branch has no changes of its own yet, so a conflict is unexpected and blocks the run.
   */
  private async baseSync(runId: number, ctx: EngineProject): Promise<void> {
    const { store } = this.options;
    if (store.listSteps(runId).some((s) => s.role === STEP_ROLE.baseSync && s.state === STEP_STATE.done)) return;
    await this.step(runId, STEP_ROLE.baseSync, RUN_STATE.sync, async (step) => {
      const output = await this.doSync(runId, ctx);
      store.saveStepOutput(step.id, output);
      if (output.status === "conflict") throw new BlockRun(baseSyncConflictReason(output.files));
    });
  }

  /** Runs or resumes the implement step. Returns true when it has finished and the next step is due, false when the run waits for the operator. */
  private async implement(runId: number, ctx: EngineProject): Promise<boolean> {
    const { store } = this.options;
    return this.runAskableStep<ImplementSummary>(runId, ctx, {
      role: STEP_ROLE.implement,
      runState: RUN_STATE.implement,
      session: async (step, s) => {
        const run = store.getRun(runId)!;
        const model = (ctx.config.models ?? this.options.models).implement;
        store.updateStep(step.id, { model });
        const worktreePath = run.worktreePath!;
        const extraMcpServers = await this.stepMcpServers(ctx, STEP_ROLE.implement);
        const approved = await this.approvedPlanForImplement(runId, worktreePath, s.resumeSessionId === undefined, ctx);
        const result = await this.runAgentStep(step, {
          taskId: run.taskId,
          role: STEP_ROLE.implement,
          title: s.task.title,
          prompt: s.composePrompt((resumeNote) => buildImplementPrompt(s.task, s.evidenceDir, approved, resumeNote)),
          cwd: worktreePath,
          model,
          resumeSessionId: s.resumeSessionId,
          extraEnvAllow: ctx.config.worktree.envAllow,
          outputSchema: implementSummarySchema,
          saveCheck: this.saveCheckOptions(worktreePath, s.evidenceDir, ctx),
          preToolUseHooks: [buildGuardHook({ worktreePath, backlogDir: ctx.backlogDir })],
          extraMcpServers,
          limits: s.limits,
        });
        if (result.kind === "result") {
          if (result.result.output?.ok === true) store.saveStepOutput(step.id, result.result.output.value);
          await this.recordImplementOutcome(runId, store.getStep(step.id)?.sessionId ?? undefined, result.result, ctx);
        }
        return result;
      },
    });
  }

  /** The latest approved plan of the run, as the plan step stored it, with `verificationPlan` holding the text with its scenarios and methods rendered in. */
  private approvedPlan(runId: number): PlanStepOutput | undefined {
    const parsed = planStepOutputSchema.safeParse(this.options.store.latestStepOutput(runId, STEP_ROLE.plan, STEP_STATE.done));
    return parsed.success ? { ...parsed.data, verificationPlan: verificationPlanMarkdown(parsed.data) } : undefined;
  }

  /** The method the approved plan expected for each numbered item, keyed "AC 3" or "DoD 1"; undefined when the plan names none. */
  private plannedMethods(runId: number): Record<string, VerificationMethod> | undefined {
    const methods = this.approvedPlan(runId)?.expectedMethods ?? [];
    if (methods.length === 0) return undefined;
    return Object.fromEntries(methods.map((m) => [`${m.kind === "ac" ? "AC" : "DoD"} ${m.number}`, m.method]));
  }

  /**
   * The approved plan for the implement prompt, with its context paths checked against the worktree again.
   * Missing paths are recorded in the task notes once, when the session starts fresh.
   */
  private async approvedPlanForImplement(runId: number, worktreePath: string, fresh: boolean, ctx: EngineProject): Promise<ApprovedPlan | undefined> {
    const plan = this.approvedPlan(runId);
    if (!plan) return undefined;
    const missingContext = await missingContextPaths(
      worktreePath,
      plan.context.map((c) => c.path),
      this.options.factoryHome,
    );
    if (fresh && missingContext.length > 0) {
      const run = this.options.store.getRun(runId)!;
      try {
        await ctx.backlog.appendNotes(run.taskId, missingContextNotes(runId, missingContext));
      } catch (err) {
        this.options.log?.(`could not append the missing context paths to ${run.taskId} for run ${runId}: ${describe(err)}`);
      }
    }
    return { ...plan, missingContext };
  }

  /**
   * Runs or resumes the fix step: the implement session (or the latest earlier fix session) resumed on the
   * implement model with the review or human comment the round started with. It can ask the operator like
   * implement does, and counts against the run budget and the per-step limits.
   */
  private async fix(runId: number, ctx: EngineProject): Promise<boolean> {
    const { store } = this.options;
    await this.reactivateForFix(store.getRun(runId)!.taskId, ctx);
    return this.runAskableStep<FixSummary>(runId, ctx, {
      role: STEP_ROLE.fix,
      runState: RUN_STATE.fix,
      session: async (step, s) => {
        const run = store.getRun(runId)!;
        const fix = this.currentRoundStart(run)?.fix;
        if (!fix) throw new BlockRun(`round ${run.round} has no text for the fix step to act on`);
        const resumeSessionId = s.resumeSessionId ?? this.latestWorkSessionId(runId, step.id);
        // A feature merge run has no implement session: its first fix session starts fresh on the implement model.
        if (!resumeSessionId && !run.featureBranch) throw new BlockRun(BLOCK_NO_IMPLEMENT_SESSION);
        const featureMerge = await this.featureContext(run, s.task, ctx);
        const model = (ctx.config.models ?? this.options.models).implement;
        store.updateStep(step.id, { model });
        const worktreePath = run.worktreePath!;
        const extraMcpServers = await this.stepMcpServers(ctx, STEP_ROLE.implement);
        const listed = this.listedStatements(runId, fix);
        const result = await this.runAgentStep(step, {
          taskId: run.taskId,
          role: STEP_ROLE.fix,
          title: s.task.title,
          prompt: s.composePrompt((resumeNote) =>
            buildFixPrompt({ taskId: run.taskId, title: s.task.title, round: run.round, fix, listed, evidenceDir: s.evidenceDir, resumeNote, featureMerge, threads: this.threadsFor(runId, run.round) }),
          ),
          cwd: worktreePath,
          model,
          resumeSessionId,
          extraEnvAllow: ctx.config.worktree.envAllow,
          outputSchema: fixSummarySchema,
          saveCheck: this.saveCheckOptions(worktreePath, s.evidenceDir, ctx),
          preToolUseHooks: [buildGuardHook({ worktreePath, backlogDir: ctx.backlogDir })],
          extraMcpServers,
          limits: s.limits,
        });
        if (result.kind === "result") {
          if (result.result.output?.ok === true) store.saveStepOutput(step.id, result.result.output.value);
          await this.recordFixOutcome(runId, run.round, fix.source, store.getStep(step.id)?.sessionId ?? undefined, result.result, ctx);
        }
        return result;
      },
      record: (_result, step) => this.recordFixStatements(runId, step),
    });
  }

  /** The statements a fix round's input lists, in its order; a ref with no statement in the run is left out. */
  private listedStatements(runId: number, fix: FixInput): Statement[] {
    const byRef = new Map(this.options.store.listStatements(runId).map((s) => [s.ref, s]));
    return fixInputParts(fix).statements.flatMap((ref) => byRef.get(ref) ?? []);
  }

  /** Writes the verdict rows of a fix step that is ending done: one per listed statement the agent answered. */
  private recordFixStatements(runId: number, step: Step): void {
    const { store } = this.options;
    const finished = store.getStep(step.id)!;
    const parsed = fixSummarySchema.safeParse(store.getStepOutput(step.id));
    if (!parsed.success) return;
    const run = store.getRun(runId)!;
    const fix = this.currentRoundStart(run)?.fix;
    const given = new Set(fix ? fixInputParts(fix).statements : []);
    if (given.size === 0) return;
    const answered = new Set(parsed.data.verdicts.map((v) => v.id));
    const unanswered = [...given].filter((ref) => !answered.has(ref));
    if (unanswered.length > 0) this.options.log?.(`the fix agent of run ${runId} gave no verdict for ${unanswered.join(", ")}, which factory listed for it, so they stay open`);
    const { rows, unlisted, noReason } = fixVerdictRows(parsed.data.verdicts, given, statementAuthor(STATEMENT_AUTHOR.fix, finished.model));
    for (const id of unlisted) this.options.log?.(`the fix agent of run ${runId} answered ${id}, which factory did not list for it, so that verdict was not stored`);
    for (const id of noReason) this.options.log?.(`the fix agent of run ${runId} declined ${id} without a reason, so that verdict was not stored`);
    store.addStatements(runId, step.id, finished.round, rows);
  }

  /** The session of the newest finished implement or fix step other than the given one: the session a fix resumes. */
  private latestWorkSessionId(runId: number, exceptStepId: number): string | undefined {
    return this.options.store
      .listSteps(runId)
      .filter((st) => st.id !== exceptStepId && st.state === STEP_STATE.done && (st.role === STEP_ROLE.implement || st.role === STEP_ROLE.fix))
      .filter((st) => st.sessionId !== null)
      .at(-1)?.sessionId ?? undefined;
  }

  /** After a fix session: reverts backlog edits and appends the round's summary to the task notes. */
  private async recordFixOutcome(
    runId: number,
    round: number,
    source: FixSource,
    stepSessionId: string | undefined,
    result: SessionResult<FixSummary>,
    ctx: EngineProject,
  ): Promise<void> {
    const run = this.options.store.getRun(runId)!;
    await this.revertBacklogEdits(runId, ctx);
    const sessionId = result.sessionId ?? stepSessionId ?? UNKNOWN_SESSION_ID;
    const output = result.output;
    const notes =
      output?.ok === true
        ? formatFixNotes(round, source, sessionId, output.value)
        : formatMissingFixNotes(round, source, sessionId, output && !output.ok ? output.message : undefined, result.resultText);
    try {
      await ctx.backlog.appendNotes(run.taskId, withSessionEndNote(notes, result));
    } catch (err) {
      this.options.log?.(`could not append notes to ${run.taskId} for run ${runId}: ${describe(err)}`);
    }
  }

  /** The run's budget: the configured per-run budget plus what resumes added. */
  private runBudgetUsd(run: Run, budgets: Budgets): number {
    return budgets.perRunUsd + run.budgetExtraUsd;
  }

  /** The newest resume of the run, not yet started by a step, that resumes the given step role. */
  private pendingResumeFor(runId: number, role: string): Resume | undefined {
    const { store } = this.options;
    const round = store.getRun(runId)?.round;
    const pending = store.pendingResume(runId);
    if (pending) return pending.role === role && pending.round === round ? pending : undefined;
    // A resumed step interrupted by a restart reruns on the limits its resume gave.
    const last = store.listSteps(runId, round).filter((s) => s.role === role).at(-1);
    const resume = last?.state === STEP_STATE.interrupted && last.resumeId !== null ? store.getResume(last.resumeId) : undefined;
    return resume?.role === role && resume.round === round ? resume : undefined;
  }

  /** Attempts of the role in the round are counted from the steps after this step id: the last resume's, or 0. */
  private attemptBoundary(runId: number, role: string, round: number): number {
    return (
      this.options.store
        .listResumes(runId)
        .filter((r) => r.role === role && r.round === round)
        .at(-1)?.lastStepId ?? 0
    );
  }

  /** The prompt note for a step resumed after it blocked: its limit when a limit stopped it, else its error. */
  private blockedResumeNoteFor(failed: Step): string {
    const limitName = failed.exitSubtype === null ? undefined : LIMIT_EXIT_NAMES[failed.exitSubtype];
    return limitName ? limitResumeNote(limitName) : blockedResumeNote(failed.error ?? failed.exitSubtype ?? "no reason recorded");
  }

  /**
   * Runs or resumes a step whose agent may ask the operator a question (implement, fix or verify). A step
   * that already finished is not rerun. A step that asked waits for the reply and then resumes the
   * asking session with it; an interrupted step resumes its session with a note, at most
   * MAX_STEP_ATTEMPTS times since the last question. Returns true when the step has finished and the
   * next one is due, false when the run waits for the operator.
   */
  private async runAskableStep<T>(runId: number, ctx: EngineProject, spec: AskableStepSpec<T>): Promise<boolean> {
    const { store } = this.options;
    const { role } = spec;
    const run = store.getRun(runId)!;
    // Plan steps that belong to a version the operator sent back are history; only the revision's own steps count.
    const planBoundary = role === STEP_ROLE.plan ? this.planBoundary(run) : 0;
    const previous = store.listSteps(runId, run.round).filter((s) => s.role === role && s.id > planBoundary);
    if (previous.some((s) => s.state === STEP_STATE.done)) {
      // A finished session is never rerun; only a later step was cut short.
      return true;
    }
    const last = previous.at(-1);
    const openOnLast = last ? store.openQuestions(runId).filter((q) => q.stepId === last.id) : [];
    if (last?.state === STEP_STATE.interrupted && openOnLast.length > 0) {
      // The session asked and was then stopped before the step could end as asked; finish that hand-off now.
      store.updateStep(last.id, { state: STEP_STATE.asked });
      this.setRunState(runId, RUN_STATE.awaitingHuman);
      await this.commentQuestions(runId, openOnLast.map((q) => q.question), ctx);
      return false;
    }
    const lastAskedIndex = previous.findLastIndex((s) => s.state === STEP_STATE.asked);
    const lastAsked = lastAskedIndex >= 0 ? previous[lastAskedIndex] : undefined;
    const reply = lastAsked ? this.replyTo(runId, lastAsked.id) : undefined;
    if (last?.state === STEP_STATE.asked && reply === undefined) {
      // Still waiting for the operator; nothing to rerun.
      this.setRunState(runId, RUN_STATE.awaitingHuman);
      return false;
    }
    const boundary = this.attemptBoundary(runId, role, run.round);
    const attemptsSinceAsked = previous.slice(lastAskedIndex + 1).filter((s) => s.id > boundary).length;
    if (attemptsSinceAsked >= MAX_STEP_ATTEMPTS) {
      throw new BlockRun(`${role} was interrupted ${attemptsSinceAsked} times; not rerunning`);
    }
    const interruptedBefore = last?.state === STEP_STATE.interrupted;
    const resume = this.pendingResumeFor(runId, role);
    const resumedFromBlock = resume !== undefined && last?.state === STEP_STATE.failed;
    const resumeSessionId =
      last?.state === STEP_STATE.asked || interruptedBefore || resumedFromBlock
        ? (last?.sessionId ?? lastAsked?.sessionId ?? undefined)
        : undefined;
    const blockedNote = resumedFromBlock && last ? this.blockedResumeNoteFor(last) : undefined;

    const budgets = { ...this.options.budgets, ...ctx.config.budgets };
    const remainingUsd = this.runBudgetUsd(run, budgets) - store.getRunCostUsd(runId);
    if (remainingUsd <= 0) throw new BlockRun(`run budget of $${this.runBudgetUsd(run, budgets)} is spent`);

    const task: TaskDetail = await ctx.backlog.getTask(run.taskId);
    const evidenceDir = evidenceOutputDir(this.options.factoryHome, runId, run.round);
    await mkdir(evidenceDir, { recursive: true });
    const composePrompt = (fresh: (resumeNote?: string) => string, replyAddendum?: string): string => {
      const addendum = replyAddendum ? `\n\n${replyAddendum}` : "";
      if (reply !== undefined && last?.state === STEP_STATE.asked) return `${replyPrompt(reply)}${addendum}`;
      if (reply !== undefined && interruptedBefore) return `${INTERRUPTED_NOTE}\n\n${replyPrompt(reply)}${addendum}`;
      // The stored session already holds the full step prompt, so only the note is sent.
      if (resumeSessionId !== undefined) return `${blockedNote ?? INTERRUPTED_NOTE}${addendum}`;
      return fresh(blockedNote ?? (interruptedBefore ? INTERRUPTED_NOTE : undefined));
    };

    const limits: SessionLimits = {
      maxTurns: resume?.turns ?? budgets.perStepTurns,
      maxBudgetUsd: remainingUsd,
      wallClockMs: minutesToMs(resume?.minutes ?? budgets.perStepMinutes),
    };
    const outcome = await this.step(
      runId,
      role,
      spec.runState,
      (step) => spec.session(step, { task, evidenceDir, composePrompt, resumeSessionId, limits }),
      (result) => (result.kind === "asked" ? STEP_STATE.asked : STEP_STATE.done),
      spec.record && ((result, step) => spec.record!(result, step)),
    );

    if (outcome.kind === "asked") {
      // Awaiting-human first: the comment write waits on the backlog CLI and the run is already replyable.
      this.setRunState(runId, RUN_STATE.awaitingHuman);
      await this.commentQuestions(runId, outcome.questions, ctx);
      return false;
    }
    return true;
  }

  /** The MCP servers the project's config allows a step, found by name in the project's and the user's Claude files. */
  private async stepMcpServers(ctx: EngineProject, role: "implement" | "verify"): Promise<Record<string, McpServerConfig>> {
    const policy = ctx.config.steps[role]?.mcp;
    if (!policy || policy.allow.length === 0) return {};
    let discovered;
    try {
      discovered = await discoverMcpServers({ projectPath: ctx.path, homeDir: this.options.homeDir });
    } catch (err) {
      throw new BlockRun(describe(err));
    }
    const selected = selectMcpServers(discovered, policy);
    if (selected.missing.length > 0 || Object.keys(selected.invalid).length > 0) {
      throw new BlockRun(unusableMcpServersReason(role, selected));
    }
    return selected.servers;
  }

  /**
   * Runs or resumes the verify step. Returns true when it has finished and the evidence step is due,
   * false when the run waits for the operator. Factory starts the configured dev server first and stops
   * it when the session ends; afterwards it blocks the run when the worktree changed, saves the
   * validated report on the step and enforces the test rerun.
   */
  private async verify(runId: number, ctx: EngineProject): Promise<boolean> {
    const { store } = this.options;
    await this.writeShoulds(runId, ctx);
    return this.runAskableStep<AgentVerifyReport>(runId, ctx, {
      role: STEP_ROLE.verify,
      runState: RUN_STATE.verify,
      record: (_result, step) => this.recordVerifyStatements(runId, step),
      session: async (step, s) => {
        const run = store.getRun(runId)!;
        const { config } = ctx;
        const model = (config.models ?? this.options.models).verify ?? (config.models ?? this.options.models).implement;
        store.updateStep(step.id, { model });
        const worktreePath = run.worktreePath!;
        const extraMcpServers = await this.stepMcpServers(ctx, STEP_ROLE.verify);
        const app = config.verify.app;
        const guidance = await checkDriveGuidance(worktreePath, app?.instructions);
        if (!guidance.found) throw new BlockRun(VERIFY_BLOCK.noDriveGuidance(guidance.missing));
        const submitted = this.submissionState(run);
        // A report accepted before a restart is published from the stored copy, without a new session.
        const restored = submitted.accepted !== undefined && store.getStep(submitted.accepted.stepId)?.state === STEP_STATE.interrupted;
        let devServer: DevServerHandle | undefined;
        try {
          if (app?.start && !restored) devServer = await this.startVerifyDevServer(ctx, app.start, app.url, worktreePath, s.evidenceDir);
          const before = await this.verifyBaseline(run, worktreePath);
          if (restored) {
            const restoredProblem = await this.worktreeProblem(worktreePath, before, runId, ctx);
            if (restoredProblem) throw new BlockRun(restoredProblem);
          }
          const testRun = config.verify.tests === undefined ? undefined : await this.factoryTestRun(run, ctx, worktreePath, s.evidenceDir);
          if (restored) {
            await this.recordAcceptedReport(step, ctx, { evidenceDir: s.evidenceDir, limits: s.limits }, testRun);
            return { kind: "result", result: RESTORED_SUBMISSION_RESULT };
          }
          const appUrl = devServer?.url ?? app?.url;
          const diff = await git(worktreePath, ["diff", run.baseSha!]);
          const featureMerge = await this.featureContext(run, s.task, ctx);
          const prompt = s.composePrompt(
            (resumeNote) =>
              buildVerifyPrompt({
                task: s.task,
                evidenceDir: s.evidenceDir,
                baseSha: run.baseSha!,
                diff,
                verificationPlan: this.approvedPlan(runId)?.verificationPlan,
                stepShoulds: planStepShoulds(this.options.store.listStatements(runId, { kind: STATEMENT_KIND.should })),
                appUrl,
                devServerStarted: devServer !== undefined,
                testRun: testRun && { command: testRun.command, exitCode: testRun.exitCode, log: testRun.log },
                appInstructions: app?.instructions,
                liveCheckUsd: config.verify.liveCheckUsd,
                resumeNote,
                featureMerge,
                threads: this.threadsFor(runId, run.round),
                submissionsUsed: submitted.used,
              }),
            [devServer && appUrl ? devServerRestartedNote(appUrl) : undefined, submitted.used > 0 ? submissionsUsedNote(submitted.used) : undefined]
              .filter((note): note is string => note !== undefined)
              .join("\n\n") || undefined,
          );
          const submission = this.verifySubmissionTool(step, { worktreePath, before, factoryRun: testRun, command: config.verify.tests });
          let outcome: AgentStepOutcome<AgentVerifyReport>;
          try {
            outcome = await this.runAgentStep(step, {
              taskId: run.taskId,
              role: STEP_ROLE.verify,
              title: s.task.title,
              prompt,
              cwd: worktreePath,
              model,
              resumeSessionId: s.resumeSessionId,
              extraEnvAllow: config.worktree.envAllow,
              submitReport: submission.handler,
              isSubmissionAccepted: submission.isAccepted,
              saveCheck: { ...this.saveCheckOptions(worktreePath, s.evidenceDir, ctx), refuseExisting: true },
              preToolUseHooks: [buildGuardHook({ worktreePath, backlogDir: ctx.backlogDir, verifyEvidenceDir: s.evidenceDir })],
              extraMcpServers,
              limits: s.limits,
            });
          } catch (err) {
            if (err instanceof EngineAborted || this.abort?.signal.aborted) throw err;
            // A failed or limited session may still have changed the worktree; say so next to the original reason.
            const problem = await this.worktreeProblem(worktreePath, before, runId, ctx);
            throw problem ? new BlockRun(`${describe(err)}; ${problem}`) : err;
          }
          const problem = await this.worktreeProblem(worktreePath, before, runId, ctx);
          // A worktree change, like a limit or an abort, stops the step before any report is published.
          if (problem) throw new BlockRun(problem);
          if (outcome.kind === "result") {
            if (outcome.result.exitSubtype === FACTORY_ENDED_AFTER_OUTPUT_SUBTYPE) {
              try {
                await ctx.backlog.appendNotes(run.taskId, withSessionEndNote(VERIFY_SESSION_NOTE_HEADING, outcome.result));
              } catch (err) {
                this.options.log?.(`could not append the verify session note to ${run.taskId} for run ${runId}: ${describe(err)}`);
              }
            }
            await this.recordAcceptedReport(step, ctx, { evidenceDir: s.evidenceDir, limits: s.limits }, testRun);
          }
          return outcome;
        } finally {
          await devServer?.stop();
        }
      },
    });
  }

  /** The round's verify submissions since the last resume, oldest first. Stored as events, so a restart keeps them. */
  private verifySubmissions(run: Run): VerifySubmissionPayload[] {
    const boundary = this.attemptBoundary(run.id, STEP_ROLE.verify, run.round);
    return this.options.store
      .listEvents({ projectId: run.projectId, taskId: run.taskId, kind: ENGINE_EVENT.verifySubmission })
      .map((e) => e.payload as VerifySubmissionPayload)
      .filter((p) => isEventOfRound(p, run) && p.stepId > boundary)
      .reverse();
  }

  /**
   * How many submissions the verify step has used, the accepted one if any, the last counted one, and
   * whether no submission may follow (the limit is used up, or a rejection no resubmission can fix).
   */
  private submissionState(run: Run): { used: number; accepted?: VerifySubmissionPayload; last?: VerifySubmissionPayload; closed: boolean } {
    const counted = this.verifySubmissions(run).filter(
      (p) => p.outcome === VERIFY_SUBMISSION_OUTCOME.accepted || p.outcome === VERIFY_SUBMISSION_OUTCOME.rejected,
    );
    const accepted = counted.find((p) => p.outcome === VERIFY_SUBMISSION_OUTCOME.accepted);
    return {
      used: counted.length,
      ...(accepted ? { accepted } : {}),
      ...(counted.length > 0 ? { last: counted.at(-1)! } : {}),
      closed: counted.length >= MAX_VERIFY_SUBMISSIONS || counted.some((p) => p.correctable === false),
    };
  }

  /** Writes one `run.verifySubmission` event and one log line for a call of the submit_report tool. */
  private recordSubmission(step: Step, payload: Omit<VerifySubmissionPayload, "runId" | "round" | "stepId">, writeEvent: boolean): void {
    const { store, logger } = this.options;
    const run = store.getRun(step.runId)!;
    if (writeEvent) {
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: ENGINE_EVENT.verifySubmission,
        payload: { runId: run.id, round: run.round, stepId: step.id, ...payload },
      });
    }
    const level = payload.outcome === VERIFY_SUBMISSION_OUTCOME.accepted || payload.outcome === VERIFY_SUBMISSION_OUTCOME.rejected ? "info" : "warn";
    logger?.[level](ENGINE_LOG.verifySubmission, {
      ...this.stepFields(run, store.getStep(step.id)!),
      attempt: payload.attempt,
      outcome: payload.outcome,
      ...(payload.path ? { path: payload.path } : {}),
      reasons: payload.reasons,
    });
  }

  /**
   * The `submit_report` tool of one verify session. Per call: a stopping engine or a changed worktree
   * refuses the call without using a submission; a finished step (accepted, or no submission left) refuses
   * it without writing; otherwise the shared validation runs. A rejection is counted and answered with
   * every error; an acceptance saves the report on the step row and the acceptance event in one
   * transaction, once. Nothing but an acceptance writes the report.
   */
  private verifySubmissionTool(
    step: Step,
    input: { worktreePath: string; before: WorktreeSnapshot; factoryRun?: TestRunResult; command?: string },
  ): { handler: SubmitReportHandler; isAccepted: () => boolean } {
    const { store, factoryHome } = this.options;
    let accepted = this.submissionState(store.getRun(step.runId)!).accepted !== undefined;
    let unsafe = false;
    const answer = (a: Omit<SubmissionAnswer, "max">): string => formatSubmissionAnswer({ ...a, max: MAX_VERIFY_SUBMISSIONS });
    const handler: SubmitReportHandler = async (candidate) => {
      const run = store.getRun(step.runId)!;
      const state = this.submissionState(run);
      const refuse = (outcome: VerifySubmissionOutcome, message: string, reasons: string[], writeEvent = false): string => {
        this.recordSubmission(step, { attempt: state.used, outcome, reasons }, writeEvent);
        return answer({ accepted: false, attempt: state.used, message });
      };
      if (this.abort?.signal.aborted || this.stopping) {
        return refuse(VERIFY_SUBMISSION_OUTCOME.refusedSafety, SUBMISSION_MESSAGE.stopping, ["the engine is stopping"]);
      }
      if (state.accepted) return refuse(VERIFY_SUBMISSION_OUTCOME.duplicate, SUBMISSION_MESSAGE.alreadyAccepted, ["a report was already accepted"]);
      if (state.closed) return refuse(VERIFY_SUBMISSION_OUTCOME.exhausted, SUBMISSION_MESSAGE.exhausted, ["no submissions remain"]);
      const changes = await worktreeChanges(input.worktreePath, input.before, await snapshotWorktree(input.worktreePath));
      if (unsafe || changes.length > 0) {
        unsafe = true;
        return refuse(
          VERIFY_SUBMISSION_OUTCOME.refusedSafety,
          SUBMISSION_MESSAGE.worktreeChanged,
          changes.slice(0, MAX_LOGGED_SUBMISSION_REASONS).map((c) => `worktree changed: ${c}`),
          true,
        );
      }
      const evidenceRoot = input.command === undefined ? "" : await trustedEvidenceFolder(factoryHome, step.runId, run.round);
      const check = await validateVerifySubmission(candidate, { factoryRun: input.factoryRun, command: input.command, evidenceRoot });
      const attempt = state.used + 1;
      if (!check.ok) {
        const correctable = check.errors.every((e) => e.correctable);
        const remaining = MAX_VERIFY_SUBMISSIONS - attempt;
        this.recordSubmission(
          step,
          {
            attempt,
            outcome: VERIFY_SUBMISSION_OUTCOME.rejected,
            correctable,
            reasons: shortReasons(check.errors, MAX_LOGGED_SUBMISSION_REASONS),
            guidance: [...new Set(check.errors.map((e) => e.guidance))].slice(0, MAX_LOGGED_SUBMISSION_REASONS),
          },
          true,
        );
        const message = !correctable ? SUBMISSION_MESSAGE.notCorrectable : remaining > 0 ? SUBMISSION_MESSAGE.rejected(remaining) : SUBMISSION_MESSAGE.lastRejected;
        return answer({ accepted: false, attempt, errors: check.errors, message });
      }
      const committed = store.transaction(() => {
        if (this.submissionState(store.getRun(step.runId)!).accepted) return false;
        store.saveStepOutput(step.id, check.report);
        this.recordSubmission(
          step,
          {
            attempt,
            outcome: VERIFY_SUBMISSION_OUTCOME.accepted,
            path: state.used === 0 ? VERIFY_SUBMISSION_PATH.firstPass : VERIFY_SUBMISSION_PATH.recovery,
            reasons: [],
          },
          true,
        );
        return true;
      });
      if (!committed) return refuse(VERIFY_SUBMISSION_OUTCOME.duplicate, SUBMISSION_MESSAGE.alreadyAccepted, ["a report was already accepted"]);
      accepted = true;
      return answer({ accepted: true, attempt, message: SUBMISSION_MESSAGE.accepted });
    };
    return { handler, isAccepted: () => accepted };
  }

  /** Why the verify step has no accepted report: what the last rejection said, or that the session never submitted. */
  private missingReportReason(run: Run): string {
    const { used, last } = this.submissionState(run);
    if (!last) return VERIFY_BLOCK.noSubmission(0);
    const reasons = last.reasons ?? [];
    const guidance = (last.guidance ?? []).map((g) => `to fix: ${g}`);
    if (last.correctable === false) return VERIFY_BLOCK.submissionRejectedFinal([...reasons, ...guidance]);
    return VERIFY_BLOCK.submissionsRejected(used, MAX_VERIFY_SUBMISSIONS, [...reasons, ...guidance]);
  }

  /**
   * Publishes the report the session got accepted, or blocks the run when it has none. The stored copy
   * (never the session's final text or structured output) goes through the shared validation again before
   * it is saved.
   */
  private async recordAcceptedReport(step: Step, ctx: EngineProject, session: VerifySession, factoryRun: TestRunResult | undefined): Promise<void> {
    const run = this.options.store.getRun(step.runId)!;
    const { accepted } = this.submissionState(run);
    if (!accepted) throw new BlockRun(this.missingReportReason(run));
    await this.recordVerifyOutcome(step, this.options.store.getStepOutput(accepted.stepId), ctx, session, factoryRun);
  }

  /**
   * The review step: a session on the review model that reads the task, the plan, the diff against base
   * and the verify results, and returns a markdown review with one blocking flag. It gets read-only
   * tools and no MCP servers (so it cannot ask a question either); factory still compares the worktree
   * before and after. The review is saved on the step row and its summary goes to the task notes.
   * A finished review is not rerun.
   */
  private async review(runId: number, ctx: EngineProject): Promise<void> {
    const { store } = this.options;
    const round = store.getRun(runId)!.round;
    const previous = store.listSteps(runId, round).filter((s) => s.role === STEP_ROLE.review);
    if (previous.some((s) => s.state === STEP_STATE.done)) return;
    const attempts = previous.filter((s) => s.id > this.attemptBoundary(runId, STEP_ROLE.review, round)).length;
    if (attempts >= MAX_STEP_ATTEMPTS) throw new BlockRun(`review was interrupted ${attempts} times; not rerunning`);
    const run = store.getRun(runId)!;
    const resume = this.pendingResumeFor(runId, STEP_ROLE.review);
    const failedBefore = previous.at(-1)?.state === STEP_STATE.failed ? previous.at(-1) : undefined;
    const resumedFromBlock = resume !== undefined && failedBefore !== undefined;
    const models = ctx.config.models ?? this.options.models;
    if (sameModelName(models.review, models.implement)) throw new BlockRun(REVIEW_BLOCK.sameModel(models.review));
    const budgets = { ...this.options.budgets, ...ctx.config.budgets };
    const remainingUsd = this.runBudgetUsd(run, budgets) - store.getRunCostUsd(runId);
    if (remainingUsd <= 0) throw new BlockRun(`run budget of $${this.runBudgetUsd(run, budgets)} is spent`);
    const worktreePath = run.worktreePath!;
    const limits: SessionLimits = {
      maxTurns: resume?.turns ?? budgets.perStepTurns,
      maxBudgetUsd: remainingUsd,
      wallClockMs: minutesToMs(resume?.minutes ?? budgets.perStepMinutes),
    };

    const finished = await this.step(runId, STEP_ROLE.review, RUN_STATE.review, async (step) => {
      store.updateStep(step.id, { model: models.review });
      const reviewPromptFor = resumedFromBlock && failedBefore.sessionId ? this.blockedResumeNoteFor(failedBefore) : undefined;
      const task: TaskDetail = await ctx.backlog.getTask(run.taskId);
      const before = await this.verifyBaseline(run, worktreePath);
      const diff = await git(worktreePath, ["diff", run.baseSha!]);
      const { report: verifyReport } = this.latestVerifyReport(runId, run.round);
      const result = await this.options.runner.run<ReviewReport>({
        onMessage: this.credentialWatcher(step),
        stepId: step.id,
        taskId: run.taskId,
        step: STEP_ROLE.review,
        title: task.title,
        prompt: reviewPromptFor ?? buildReviewPrompt({
          task,
          evidenceDir: evidenceOutputDir(this.options.factoryHome, runId, run.round),
          baseSha: run.baseSha!,
          diff,
          verificationPlan: this.approvedPlan(runId)?.verificationPlan,
          verifyReport,
          featureMerge: await this.featureContext(run, task, ctx),
          threads: this.threadsFor(runId, run.round, "review"),
          resumeNote: resumedFromBlock ? this.blockedResumeNoteFor(failedBefore) : previous.length > 0 ? INTERRUPTED_NOTE : undefined,
        }),
        ...(resumedFromBlock && failedBefore.sessionId ? { resumeSessionId: failedBefore.sessionId } : {}),
        cwd: worktreePath,
        model: models.review,
        extraEnvAllow: ctx.config.worktree.envAllow,
        outputSchema: reviewReportSchema,
        tools: [...REVIEW_TOOLS],
        mcpServers: {},
        limits,
        signal: this.abort?.signal,
      });
      if (result.exitSubtype === FACTORY_ABORTED_SUBTYPE) throw new EngineAborted();
      this.logEndedAfterOutput(step, result);
      const problem = await this.worktreeProblem(worktreePath, before, runId, ctx);
      const reason = failureReason(result);
      if (reason) throw new BlockRun(problem ? `${reason}; ${problem}` : reason);
      if (problem) throw new BlockRun(problem);
      const output = result.output;
      if (output?.ok !== true) throw new BlockRun(REVIEW_BLOCK.noReview(output && !output.ok ? output.message : undefined));
      store.saveStepOutput(step.id, output.value);
      return { report: output.value, result };
    }, undefined, (_result, step) => this.recordReviewStatements(runId, step));
    // The notes say whether the review blocks merging, which depends on the rows the step wrote when it ended.
    try {
      const blocking = this.reviewBlocks(runId, round, finished.report);
      await ctx.backlog.appendNotes(run.taskId, withSessionEndNote(formatReviewNotes(runId, models.review, finished.report, blocking), finished.result));
    } catch (err) {
      this.options.log?.(`could not append the review summary to ${run.taskId} for run ${runId}: ${describe(err)}`);
    }
  }

  /**
   * Writes the run's shoulds before its first verify attempt: one per acceptance criterion and definition of
   * done item of the task, and one per check factory makes itself. A run that already has them, or whose
   * round already has a finished verify step (it began before statements existed), gets none.
   */
  private async writeShoulds(runId: number, ctx: EngineProject): Promise<void> {
    const { store } = this.options;
    const run = store.getRun(runId)!;
    if (store.hasShoulds(runId)) return;
    if (store.listSteps(runId, run.round).some((s) => s.role === STEP_ROLE.verify && s.state === STEP_STATE.done)) return;
    const task: TaskDetail = await ctx.backlog.getTask(run.taskId);
    store.addStatements(runId, null, run.round, shouldRows(task));
  }

  /** The refs of the shoulds the round shows as replaced, withdrawn or not yet judged: nothing judges them in that round. */
  private unjudgedShoulds(runId: number, round: number): Set<string> {
    const unjudged: readonly string[] = [VERDICT_STATUS.replaced, VERDICT_STATUS.withdrawn, VERDICT_STATUS.notYetJudged];
    return new Set(effectiveStatuses(this.options.store.listStatements(runId), round).filter((e) => unjudged.includes(e.status)).map((e) => e.should));
  }

  private shouldRefs(runId: number): ShouldRefs {
    const statements = this.options.store.listStatements(runId);
    return shouldRefsOf(statements.filter((s) => s.kind === STATEMENT_KIND.should), replacementIndex(statements));
  }

  /** Writes the rows of a verify step that is ending done, from the report saved on it. An unreadable report writes none. */
  private recordVerifyStatements(runId: number, step: Step): void {
    const { store } = this.options;
    const finished = store.getStep(step.id)!;
    const parsed = storedVerifyReportSchema.safeParse(store.getStepOutput(step.id));
    if (!parsed.success) {
      this.options.log?.(`the verify report of run ${runId} is not valid, so no statements were written for it: ${parsed.error.message}`);
      return;
    }
    const open = openThreads(store.listStatements(runId), { raisedBefore: finished.round, throughRound: finished.round });
    const { rows, closing } = reconcileOwnProblems(open, verifyRows(
        parsed.data as VerifyReport,
        this.shouldRefs(runId),
        statementAuthor(STATEMENT_AUTHOR.verify, finished.model),
        planStepShoulds(store.listStatements(runId, { kind: STATEMENT_KIND.should })),
        (m) => this.options.log?.(`run ${runId}: ${m}`),
      ), STATEMENT_AUTHOR.verify);
    store.addStatements(runId, step.id, finished.round, [...rows, ...closing]);
  }

  /** Writes the rows of a review step that is ending done, from the review saved on it. */
  private recordReviewStatements(runId: number, step: Step): void {
    const { store } = this.options;
    const finished = store.getStep(step.id)!;
    const parsed = storedReviewReportSchema.safeParse(store.getStepOutput(step.id));
    if (!parsed.success) {
      this.options.log?.(`the review of run ${runId} is not valid, so no statements were written for it: ${parsed.error.message}`);
      return;
    }
    const author = statementAuthor(STATEMENT_AUTHOR.review, finished.model);
    const given = new Set(this.threadsFor(runId, finished.round, "review").threads.map((t) => t.ref));
    const statements = store.listStatements(runId);
    const { rows: verdicts, rejected, refused: refusedVerdicts } = reviewVerdictRows(parsed.data.threadVerdicts, given, author, statements);
    for (const id of rejected) this.options.log?.(`the review of run ${runId} answered ${id}, which factory did not list for it, so that verdict was not stored`);
    const { rows: changed, refused } = checkStatementRows(reviewRows(parsed.data, this.shouldRefs(runId), author), statements, { listed: given });
    for (const r of [...refused, ...refusedVerdicts]) this.options.log?.(`run ${runId} review: statement '${r.row.title}' not stored: ${r.reason}`);
    // A listed thread is answered by a stored verdict or by a stored row that replaces it; a refused one leaves it open.
    const answered = new Set([...verdicts.flatMap((v) => v.replyTo ?? []), ...changed.flatMap((r) => r.replaces ?? [])]);
    const unanswered = [...given].filter((ref) => !answered.has(ref));
    if (unanswered.length > 0) this.options.log?.(`the review of run ${runId} gave no verdict for ${unanswered.join(", ")}, which factory listed for it, so they stay open`);
    store.addStatements(runId, step.id, finished.round, [...changed, ...verdicts]);
  }

  /**
   * The open problems and choices raised before the round, and the operator's statements, for the prompts of a
   * later round. Empty for a run with no statement rows and for round 1.
   */
  private threadsFor(runId: number, round: number, audience: ThreadAudience = "all"): ThreadsContext {
    const statements = this.options.store.listStatements(runId);
    if (!statements.some((s) => s.kind === STATEMENT_KIND.should)) return { threads: [], operator: [] };
    const open = openThreads(statements, { raisedBefore: round, throughRound: round });
    const ownRoles: readonly string[] = [STATEMENT_AUTHOR.factory, STATEMENT_AUTHOR.verify];
    const threads =
      audience === "review"
        ? // Factory and verify write their own problems again each round and close them themselves, so the reviewer is not asked about them.
          open.filter((t) => t.kind !== STATEMENT_KIND.problem || !ownRoles.includes(statementRole(t.author)))
        : open;
    return { threads, operator: operatorStatements(statements), fixReplies: latestFixReplies(statements) };
  }

  /** Starts the project's dev server for the verify session; a failure to start blocks the run, an engine stop interrupts the step. */
  private async startVerifyDevServer(
    ctx: EngineProject,
    start: string,
    url: string,
    worktreePath: string,
    evidenceDir: string,
  ): Promise<DevServerHandle> {
    const starting = startDevServer({
      start,
      url,
      cwd: worktreePath,
      env: buildChildEnv(this.options.env ?? process.env, ctx.config.worktree.envAllow),
      logPath: path.join(evidenceDir, DEV_SERVER_LOG_FILE),
      readyTimeoutMs: this.options.devServerReadyTimeoutMs,
    });
    const signal = this.abort?.signal;
    const aborted = new Promise<never>((_, reject) => {
      if (signal?.aborted) reject(new EngineAborted());
      signal?.addEventListener("abort", () => reject(new EngineAborted()), { once: true });
    });
    try {
      return await Promise.race([starting, aborted]);
    } catch (err) {
      // Whatever ends the wait, a server that still comes up is stopped.
      starting.then((handle) => handle.stop(), () => undefined);
      if (err instanceof EngineAborted) throw err;
      throw new BlockRun(VERIFY_BLOCK.devServer(describe(err)));
    }
  }

  /**
   * Runs the project's verify.tests command itself, in the run's worktree, and returns the recorded result.
   * A complete result of this round that matches the command and the worktree revision is reused, so a
   * reply or a restart does not run the tests again; a new round, a changed command or a new commit
   * runs them again. The run is a `test-run` step row; its log goes in the round's evidence folder under a
   * name no earlier run of the round used. A nonzero exit is a result for Verify; a timeout, a launch
   * failure or an unusable log blocks the run, and an engine stop leaves the row interrupted.
   */
  private async factoryTestRun(run: Run, ctx: EngineProject, worktreePath: string, evidenceDir: string): Promise<TestRunResult> {
    const { store } = this.options;
    const command = ctx.config.verify.tests!;
    const rows = store.listSteps(run.id, run.round).filter((r) => r.role === STEP_ROLE.testRun);
    const recorded = rows
      .filter((r) => r.state === STEP_STATE.done)
      .map((r) => store.getStepOutput(r.id))
      .filter(isTestRunResult);
    const reusable = await findReusableTestRun({ results: recorded, command, snapshot: await snapshotWorktree(worktreePath), evidenceDir });
    if (reusable) return reusable;
    const budgets = { ...this.options.budgets, ...ctx.config.budgets };
    const step = store.createStep({ runId: run.id, role: STEP_ROLE.testRun, state: STEP_STATE.running, startedAt: Date.now() });
    let state: string = STEP_STATE.failed;
    let error: string | undefined;
    try {
      const ran = await runConfiguredTests({
        command,
        cwd: worktreePath,
        env: this.options.env ?? process.env,
        envAllow: ctx.config.worktree.envAllow,
        evidenceDir,
        logName: testRunLogName(rows.length + 1),
        timeoutMs: this.options.testRunTimeoutMs ?? minutesToMs(budgets.perStepMinutes),
        signal: this.abort?.signal,
      });
      const after = await snapshotWorktree(worktreePath);
      const result: TestRunResult = { ...ran, head: after.head, revisionKey: snapshotKey(after) };
      store.saveStepOutput(step.id, result);
      state = STEP_STATE.done;
      return result;
    } catch (err) {
      if (err instanceof CommandAborted || err instanceof EngineAborted || this.abort?.signal.aborted) {
        state = STEP_STATE.interrupted;
        throw new EngineAborted();
      }
      error = describe(err);
      throw err;
    } finally {
      store.updateStep(step.id, { state, endedAt: Date.now(), ...(error ? { error } : {}) });
    }
  }

  /**
   * The worktree state the verify step compares against. The round's first verify attempt takes it, after
   * the dev server is ready, and stores it as an event; every later attempt in that round (after an
   * interruption, a restart or a reply) reuses it, so an edit made before the interruption is still
   * caught. The one exception is adoptFactoryCommits, which stores a newer snapshot when factory's own
   * revert commit moved HEAD. A new round takes its own, since the earlier round's fixes changed the worktree.
   */
  private async verifyBaseline(run: Run, worktreePath: string): Promise<WorktreeSnapshot> {
    const { store } = this.options;
    const stored = store
      .listEvents({ projectId: run.projectId, taskId: run.taskId })
      // Newest first, so the first match is the latest baseline of the round.
      .filter((e) => e.kind === ENGINE_EVENT.verifyBaseline && isEventOfRound(e.payload, run))
      .at(0);
    if (stored) return (stored.payload as { snapshot: WorktreeSnapshot }).snapshot;
    const snapshot = await snapshotWorktree(worktreePath);
    store.appendEvent({
      projectId: run.projectId,
      taskId: run.taskId,
      kind: ENGINE_EVENT.verifyBaseline,
      payload: { runId: run.id, round: run.round, snapshot },
    });
    return snapshot;
  }

  /**
   * After a verify session, however it ended: reverts backlog edits as after implement, and compares the
   * worktree with the baseline (the verify agent may write only to the evidence folder). The comparison
   * is taken first so the revert cannot hide a change. Returns the block reason, or undefined when all is
   * clean.
   */
  private async worktreeProblem(worktreePath: string, before: WorktreeSnapshot, runId: number, ctx: EngineProject): Promise<string | undefined> {
    const changed = await worktreeChanges(worktreePath, before, await snapshotWorktree(worktreePath));
    const problems: string[] = [];
    try {
      await this.revertBacklogEdits(runId, ctx);
    } catch (err) {
      problems.push(describe(err));
    }
    if (changed.length === 0 && problems.length === 0) await this.adoptFactoryCommits(runId, worktreePath, before);
    if (changed.length > 0) {
      const shown = changed.slice(0, MAX_REPORTED_CHANGED_PATHS);
      problems.unshift(VERIFY_BLOCK.worktreeChanged(shown, changed.length - shown.length));
    }
    return problems.length > 0 ? problems.join("; ") : undefined;
  }

  /**
   * When the revert above added a commit although the session changed nothing, the commit is factory's
   * own. The round's baseline then moves to the new HEAD, so a later attempt in the round (after a reply
   * or a restart) does not count factory's commit as a change by the agent.
   */
  private async adoptFactoryCommits(runId: number, worktreePath: string, before: WorktreeSnapshot): Promise<void> {
    const after = await snapshotWorktree(worktreePath);
    if (after.head === before.head) return;
    const run = this.options.store.getRun(runId)!;
    this.options.store.appendEvent({
      projectId: run.projectId,
      taskId: run.taskId,
      kind: ENGINE_EVENT.verifyBaseline,
      payload: { runId, round: run.round, snapshot: after },
    });
  }

  /**
   * Saves the validated report on the verify step, with the test run factory made as its `testRun` (the
   * agent supplies only the failing test names and the excerpt), then enforces that run when the project
   * configures one. A run that failed passes only when every failing test the agent lists also fails on
   * the base commit, which a small agent checks on a temporary worktree there.
   */
  private async recordVerifyOutcome(
    step: Step,
    submitted: unknown,
    ctx: EngineProject,
    session: VerifySession,
    factoryRun: TestRunResult | undefined,
  ): Promise<void> {
    const { store } = this.options;
    const command = ctx.config.verify.tests;
    // The folder matters only to the test log rules, so a project without a test command never reads it here.
    const root = command === undefined ? "" : await trustedEvidenceFolder(this.options.factoryHome, step.runId, step.round);
    // The same checks the submit_report tool ran, once more before anything is saved.
    const check = await validateVerifySubmission(submitted, { factoryRun, command, evidenceRoot: root });
    const report = check.ok ? check.report : verifyReportSchema.safeParse(submitted).data;
    if (report === undefined) throw new BlockRun(check.ok ? VERIFY_BLOCK.noReport(undefined) : check.blocks.join("; "));
    const agentRun = report.testRun;
    const failed = factoryRun !== undefined && factoryRun.exitCode !== 0;
    const testRun =
      command !== undefined && factoryRun
        ? {
            command: factoryRun.command,
            exitCode: factoryRun.exitCode,
            transcript: factoryRun.log,
            ...(failed && agentRun?.failures ? { failures: agentRun.failures } : {}),
            ...(failed && agentRun?.excerpt ? { excerpt: agentRun.excerpt } : {}),
          }
        : undefined;
    const stored: VerifyReport = { ...report, testRun };
    store.saveStepOutput(step.id, stored);
    if (!report.driveGuidance.found) throw new BlockRun(VERIFY_BLOCK.agentFoundNoGuidance(report.driveGuidance.source.trim()));
    if (command === undefined) return;
    if (!testRun || !factoryRun) throw new BlockRun(VERIFY_BLOCK.testRunMissing(command));
    const problems: string[] = [];
    if (testRun.command.trim() !== command.trim()) problems.push(VERIFY_BLOCK.testCommandMismatch(testRun.command.trim(), command.trim()));
    if (!check.ok) problems.push(...check.blocks);
    else if (testRun.exitCode !== 0 && problems.length === 0) {
      const failures = [...new Set((testRun.failures ?? []).map((f) => f.trim()).filter((f) => f !== ""))];
      // The comparison is saved on the base-tests step; startVerifyFixRound sends the new failures back to the implementer.
      await this.compareFailuresWithBase(step, ctx, session, { command: testRun.command, exitCode: testRun.exitCode, failures });
    }
    if (problems.length > 0) throw new BlockRun(problems.join("; "));
  }

  /**
   * Reruns the failing tests of the verify rerun on the run's base commit: makes a temporary worktree
   * there, prepares it the way the run's worktree was, and lets a small agent work out how to run those
   * tests and report which still fail. The comparison is saved on a base-tests step row. Throws BlockRun
   * when the check could not be made.
   */
  private async compareFailuresWithBase(
    verifyStep: Step,
    ctx: EngineProject,
    session: VerifySession,
    rerun: { command: string; exitCode: number; failures: readonly string[] },
  ): Promise<BaseComparison> {
    const { store, factoryHome } = this.options;
    const run = store.getRun(verifyStep.runId)!;
    const baseSha = run.baseSha!;
    const basePath = path.join(factoryHome, RUNS_DIR, String(run.id), BASE_WORKTREE_DIR);
    const models = ctx.config.models ?? this.options.models;
    const model = models.verify ?? models.implement;
    const budgets = { ...this.options.budgets, ...ctx.config.budgets };
    const remainingUsd = this.runBudgetUsd(run, budgets) - store.getRunCostUsd(run.id);
    if (remainingUsd <= 0) throw new BlockRun(VERIFY_BLOCK.baseTestsFailed(`run budget of $${this.runBudgetUsd(run, budgets)} is spent`));
    const limits: SessionLimits = {
      maxTurns: Math.min(budgets.perStepTurns, BASE_TESTS_MAX_TURNS),
      maxBudgetUsd: remainingUsd,
      wallClockMs: Math.min(minutesToMs(budgets.perStepMinutes), BASE_TESTS_WALL_CLOCK_MS),
    };
    const step = store.createStep({ runId: run.id, role: STEP_ROLE.baseTests, state: STEP_STATE.running, startedAt: Date.now() });
    store.updateStep(step.id, { model });
    let state: string = STEP_STATE.failed;
    let error: string | undefined;
    try {
      try {
        await addDetachedWorktree({ mainCheckout: ctx.path, worktreePath: basePath, sha: baseSha });
        await prepareWorktree({
          mainCheckout: ctx.path,
          worktreePath: basePath,
          factoryHome,
          runId: run.id,
          copyFiles: ctx.config.worktree.copyFiles,
          setup: ctx.config.worktree.setup,
          envAllow: ctx.config.worktree.envAllow,
          env: this.options.env,
          commandTimeoutMs: this.options.setupTimeoutMs ?? SETUP_COMMAND_TIMEOUT_MS,
          signal: this.abort?.signal,
          outputDir: path.join(prepareOutputDir(factoryHome, run.id), `${BASE_TESTS_SETUP_DIR}-round-${run.round}`),
        });
        const collector = createQuestionCollector({
          cwd: basePath,
          evidenceDir: session.evidenceDir,
          env: this.options.env,
          envAllow: ctx.config.worktree.envAllow,
          signal: this.abort?.signal,
          logPrefix: BASE_LOG_PREFIX,
          refuseExisting: true,
        });
        const result = await this.options.runner.run({
          onMessage: this.credentialWatcher(step),
          stepId: step.id,
          taskId: run.taskId,
          step: STEP_ROLE.baseTests,
          title: `${run.taskId}: failing tests on base`,
          prompt: buildBaseTestsPrompt({
            testCommand: rerun.command,
            baseSha,
            failures: rerun.failures,
            evidenceDir: session.evidenceDir,
            setupCommands: ctx.config.worktree.setup,
          }),
          cwd: basePath,
          model,
          extraEnvAllow: ctx.config.worktree.envAllow,
          outputSchema: baseTestsReportSchema,
          preToolUseHooks: [buildGuardHook({ worktreePath: basePath, backlogDir: ctx.backlogDir, verifyEvidenceDir: session.evidenceDir })],
          mcpServers: collector.mcpServers,
          limits,
          signal: this.abort?.signal,
        });
        if (result.exitSubtype === FACTORY_ABORTED_SUBTYPE) throw new EngineAborted();
        const reason = failureReason(result);
        if (collector.questions.length > 0) throw new BlockRun(VERIFY_BLOCK.baseTestsAsked(collector.questions));
        if (reason) throw new BlockRun(reason);
        const reported = result.output;
        if (reported?.ok !== true) throw new BlockRun(VERIFY_BLOCK.baseTestsNoReport(reported && !reported.ok ? reported.message : undefined));
        const comparison: BaseComparison = {
          command: rerun.command,
          exitCode: rerun.exitCode,
          baseSha,
          entries: classifyFailures(rerun.failures, reported.value),
          summary: reported.value.summary,
        };
        store.saveStepOutput(step.id, comparison);
        state = STEP_STATE.done;
        return comparison;
      } finally {
        await removeDetachedWorktree({ mainCheckout: ctx.path, worktreePath: basePath }).catch((err) =>
          this.options.log?.(`could not remove the base worktree of run ${run.id}: ${describe(err)}`),
        );
      }
    } catch (err) {
      if (err instanceof EngineAborted || this.abort?.signal.aborted) {
        state = STEP_STATE.interrupted;
        throw err;
      }
      error = describe(err);
      throw err instanceof BlockRun ? new BlockRun(VERIFY_BLOCK.baseTestsFailed(err.message)) : new BlockRun(VERIFY_BLOCK.baseTestsFailed(error));
    } finally {
      store.updateStep(step.id, { state, endedAt: Date.now(), ...(error ? { error } : {}) });
    }
  }

  /** Where and how an agent's `save_check` commands run: the step's worktree, logs in its evidence folder, the project's environment allowlist. */
  private saveCheckOptions(worktreePath: string, evidenceDir: string, ctx: EngineProject): Omit<SaveCheckOptions, "signal"> {
    return { cwd: worktreePath, evidenceDir, env: this.options.env, envAllow: ctx.config.worktree.envAllow };
  }

  /** The operator's reply to the questions asked in a step, or undefined while any of them is unanswered. */
  private replyTo(runId: number, stepId: number): string | undefined {
    const questions = this.options.store.listQuestions(runId).filter((q) => q.stepId === stepId);
    if (questions.length === 0 || questions.some((q) => q.reply === null)) return undefined;
    return questions.at(-1)!.reply!;
  }

  /**
   * Runs one agent session for a step row with the factory question server attached. Questions the
   * agent asked are stored even when the session failed, hit a limit or was aborted. A failure or limit
   * blocks the run (its reason lists the questions); a missing structured summary does not block a
   * session that asked. Otherwise questions end the step as asked and anything else returns the session result.
   */
  private async runAgentStep<T>(
    step: Step,
    input: Omit<SessionRunInput<T>, "stepId" | "step" | "mcpServers" | "signal"> & {
      role: string;
      /** MCP servers the project's config allows this step, added to factory's question server. */
      extraMcpServers?: Record<string, McpServerConfig>;
      /** Gives the agent the `save_check` tool, writing logs in this evidence folder. */
      saveCheck?: Omit<SaveCheckOptions, "signal">;
      /** Gives the agent the `submit_report` tool, backed by this handler. */
      submitReport?: SubmitReportHandler;
    },
  ): Promise<AgentStepOutcome<T>> {
    const { role, extraMcpServers, saveCheck, submitReport, ...rest } = input;
    const collector = createQuestionCollector(saveCheck && { ...saveCheck, signal: this.abort?.signal }, { submitReport });
    const result = await this.options.runner.run<T>({
      ...rest,
      onMessage: this.credentialWatcher(step),
      stepId: step.id,
      step: role,
      mcpServers: { ...extraMcpServers, ...collector.mcpServers },
      signal: this.abort?.signal,
    });
    for (const question of collector.questions) {
      this.options.store.addQuestion({ runId: step.runId, stepId: step.id, question });
    }
    if (result.exitSubtype === FACTORY_ABORTED_SUBTYPE) throw new EngineAborted();
    this.logEndedAfterOutput(step, result);
    const asked = collector.questions.length > 0;
    const reason = failureReason(result);
    // A session that asked and then could not produce its structured summary still counts as asked.
    const onlyStructuredOutputFailed = !result.limitHit && result.exitSubtype === STRUCTURED_OUTPUT_FAILURE_SUBTYPE;
    if (reason && !(asked && onlyStructuredOutputFailed)) {
      throw new BlockRun(asked ? blockedWithQuestionsReason(reason, collector.questions) : reason);
    }
    if (asked) return { kind: "asked", questions: [...collector.questions] };
    return { kind: "result", result };
  }

  /** Logs a session factory ended after its output; the task notes of the step say so too. */
  private logEndedAfterOutput(step: Step, result: SessionResult): void {
    if (result.exitSubtype === FACTORY_ENDED_AFTER_OUTPUT_SUBTYPE) this.options.log?.(endedAfterOutputLog(step.role, step.runId));
  }

  /** Comments the questions on the task; a failed comment write is logged. */
  private async commentQuestions(runId: number, questions: readonly string[], ctx: EngineProject): Promise<void> {
    const run = this.options.store.getRun(runId)!;
    try {
      await ctx.backlog.addComment(run.taskId, questionComment(runId, questions), COMMENT_AUTHOR);
    } catch (err) {
      this.options.log?.(`could not comment the question on ${run.taskId} for run ${runId}: ${describe(err)}`);
    }
  }

  /**
   * Records the operator's reply to the open questions of a run's asked step (implement, fix or verify), puts
   * the run back in that step's state and starts the engine; the next attempt resumes the asking session.
   * Throws ReplyError when the run cannot take a reply.
   */
  async reply(runId: number, text: string): Promise<void> {
    const { store } = this.options;
    if (this.stopping) throw new ReplyError(REPLY_ERROR_CODE.stopping, "the engine is shutting down");
    const run = store.getRun(runId);
    if (!run) throw new ReplyError(REPLY_ERROR_CODE.notFound, `run ${runId} does not exist`);
    if (text.trim().length === 0) throw new ReplyError(REPLY_ERROR_CODE.emptyReply, "the reply is empty");
    if (run.state === RUN_STATE.awaitingPlan) {
      throw new ReplyError(REPLY_ERROR_CODE.notWaiting, `run ${runId} is waiting for plan approval, not for a reply to a question`);
    }
    if (run.state !== RUN_STATE.awaitingHuman) {
      throw new ReplyError(REPLY_ERROR_CODE.notWaiting, `run ${runId} is ${run.state}, not ${RUN_STATE.awaitingHuman}`);
    }
    const target = replyTarget(store, run);
    const open = target?.questions ?? [];
    if (!target || open.length === 0) {
      throw new ReplyError(REPLY_ERROR_CODE.noOpenQuestion, `run ${runId} has no open question`);
    }
    store.transaction(() => {
      for (const q of open) store.answerQuestion(q.id, text);
      this.setRunState(runId, RUN_STATE_FOR_ROLE[target.step.role]!);
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: RUN_REPLIED_EVENT,
        payload: { runId, questionIds: open.map((q) => q.id), reply: text },
      });
    });
    try {
      const project = store.getProject(run.projectId);
      const ctx = project && (await this.options.resolveProject(project));
      await ctx?.backlog.addComment(run.taskId, replyComment(runId, text), COMMENT_AUTHOR);
    } catch (err) {
      this.options.log?.(`could not comment the reply on ${run.taskId} for run ${runId}: ${describe(err)}`);
    }
    this.kick();
  }

  /**
   * Aborts a run that is not finished: a run with a live agent session has the session stopped first. The
   * run moves to aborted, the abort is recorded as a decision (time and actor) and the task gets a comment
   * when its project is available. Refuses a finished or merging run and changes nothing then. Throws AbortError.
   */
  async abortRun(runId: number, actor: string): Promise<void> {
    await this.abortBlocked(runId, actor, false);
  }

  /**
   * Aborts a run like abortRun (not one waiting for plan approval) and queues a fresh run for the same task in the same transaction, so the task
   * never has a gap with no open run. Returns the new run. Throws AbortError like abortRun.
   */
  async retryRun(runId: number, actor: string): Promise<Run> {
    const fresh = await this.abortBlocked(runId, actor, true);
    this.kick();
    return fresh!;
  }

  /**
   * Resumes a blocked run from the step that blocked it, in its existing worktree and branch: the run goes
   * back to that step's state and the engine is kicked, so the loop skips every finished step and reruns
   * the blocked one. An agent step that was stopped resumes its Claude session with a note. The limits are
   * for the resumed step only (turns, minutes) or added to the run budget (budgetUsd), and are recorded
   * with the actor. Returns the resume record. Throws ResumeError and changes nothing then.
   */
  async resumeRun(runId: number, actor: string, limits: ResumeLimits = {}): Promise<Resume> {
    const { store } = this.options;
    if (this.stopping) throw new ResumeError(RESUME_ERROR_CODE.stopping, "the engine is shutting down");
    validateResumeLimits(limits);
    const resume = store.transaction(() => {
      const run = store.getRun(runId);
      if (!run) throw new ResumeError(RESUME_ERROR_CODE.notFound, `run ${runId} does not exist`);
      if (run.state !== RUN_STATE.blocked) {
        throw new ResumeError(RESUME_ERROR_CODE.notBlocked, `run ${runId} is ${run.state}, not ${RUN_STATE.blocked}`);
      }
      const role = this.blockedStepRole(run);
      const state = role === undefined ? undefined : RESUME_STATE_FOR_ROLE[role];
      if (role === undefined || state === undefined) {
        throw new ResumeError(RESUME_ERROR_CODE.notResumable, `run ${runId} has no blocked step to resume from`);
      }
      if ((limits.turns !== undefined || limits.minutes !== undefined) && !AGENT_STEP_ROLES.includes(role)) {
        throw new ResumeError(RESUME_ERROR_CODE.invalidLimit, `the ${role} step runs no agent session, so turns and minutes do not apply to it`);
      }
      const added = store.addResume({
        runId,
        role,
        round: run.round,
        actor,
        turns: limits.turns ?? null,
        minutes: limits.minutes ?? null,
        budgetUsd: limits.budgetUsd ?? null,
        lastStepId: store.listSteps(runId).at(-1)?.id ?? 0,
      });
      store.updateRun(runId, {
        outcome: null,
        ...(limits.budgetUsd === undefined ? {} : { budgetExtraUsd: run.budgetExtraUsd + limits.budgetUsd }),
      });
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: RUN_RESUMED_EVENT,
        payload: { runId, actor, step: role, round: run.round, ...limits },
      });
      this.setRunState(runId, state);
      return added;
    });
    this.kick();
    const run = store.getRun(runId)!;
    try {
      const project = store.getProject(run.projectId);
      const ctx = project && (await this.options.resolveProject(project));
      await ctx?.backlog.addComment(run.taskId, resumedComment(runId, actor, resume.role, describeResumeLimits(limits)), COMMENT_AUTHOR);
    } catch (err) {
      this.options.log?.(`could not comment the resume on ${run.taskId} for run ${runId}: ${describe(err)}`);
    }
    return resume;
  }

  /** The role of the step that blocked the run, from the run's latest blocked event. */
  private blockedStepRole(run: Run): string | undefined {
    const blocked = this.options.store
      .listEvents({ projectId: run.projectId, taskId: run.taskId })
      .filter((e) => e.kind === ENGINE_EVENT.blocked && (e.payload as { runId?: number }).runId === run.id)
      .at(-1);
    const step = (blocked?.payload as { step?: unknown } | undefined)?.step;
    return typeof step === "string" ? step : undefined;
  }

  /** How an abort treats a run: a blocked run, a run waiting for plan approval, or a live one (its work is stopped first); undefined when it cannot be aborted. */
  private abortKind(run: Run, retry: boolean): "blocked" | "plan" | "live" | undefined {
    if (run.state === RUN_STATE.blocked) return "blocked";
    // A run whose plan waits for approval can be aborted but not retried: nothing was claimed, so the task stays ready.
    if (run.state === RUN_STATE.awaitingPlan) return retry ? undefined : "plan";
    return LIVE_ABORT_RUN_STATES.includes(run.state) ? "live" : undefined;
  }

  private notAbortable(run: Run): AbortError {
    return new AbortError(ABORT_ERROR_CODE.notBlocked, `run ${run.id} is ${run.state}; only a blocked, queued, waiting or in-flight run can be aborted (a merging run cannot)`);
  }

  /**
   * Aborts a run that is not finished. A run with live work first has its abort signal fired, which stops its
   * agent session, and the engine waits (at most ABORT_WAIT_MS) for that work to end; the state is then checked
   * again and the run moves to aborted in one transaction with the decision and, for a retry, the fresh run.
   */
  private async abortBlocked(runId: number, actor: string, retry: boolean): Promise<Run | undefined> {
    // Until the aborted state is committed the scheduler must not start the run again from a stale snapshot of its open state.
    this.aborting.add(runId);
    try {
      return await this.abortRunNow(runId, actor, retry);
    } finally {
      this.aborting.delete(runId);
    }
  }

  private async abortRunNow(runId: number, actor: string, retry: boolean): Promise<Run | undefined> {
    const { store } = this.options;
    if (this.stopping) throw new AbortError(ABORT_ERROR_CODE.stopping, "the engine is shutting down");
    const first = store.getRun(runId);
    if (!first) throw new AbortError(ABORT_ERROR_CODE.notFound, `run ${runId} does not exist`);
    if (!this.abortKind(first, retry)) throw this.notAbortable(first);
    const working = this.active.get(runId);
    if (working) {
      working.abort.abort();
      let timer: NodeJS.Timeout | undefined;
      const timedOut = new Promise<"timeout">((resolve) => {
        timer = setTimeout(() => resolve("timeout"), this.options.abortWaitMs ?? ABORT_WAIT_MS);
      });
      const ended = await Promise.race([working.done.then(() => "ended" as const), timedOut]);
      clearTimeout(timer);
      if (ended === "timeout") this.options.log?.(`run ${runId} did not stop within the abort wait; aborting it anyway`);
    }
    let kind = "blocked" as "blocked" | "plan" | "live";
    let stateWas = first.state;
    const fresh = store.transaction(() => {
      const run = store.getRun(runId)!;
      const found = this.abortKind(run, retry);
      if (!found) throw this.notAbortable(run);
      kind = found;
      stateWas = run.state;
      this.setRunState(runId, RUN_STATE.aborted);
      store.addDecision({ runId, kind: "abort", comment: abortDecisionComment(actor) });
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: RUN_ABORTED_EVENT,
        payload: { runId, actor, from: run.state, sessionStopped: working !== undefined },
      });
      if (!retry) return undefined;
      const next = store.createRun({
        projectId: run.projectId,
        taskId: run.taskId,
        state: RUN_STATE.queued,
        factoryVersion: this.options.factoryVersion,
      });
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: RUN_RETRIED_EVENT,
        payload: { runId, newRunId: next.id, actor },
      });
      return next;
    });
    const run = store.getRun(runId)!;
    try {
      const project = store.getProject(run.projectId);
      const ctx = project && (await this.options.resolveProject(project));
      const text = fresh
        ? retriedComment(runId, actor, fresh.runNumber)
        : kind === "plan"
          ? planAbortedComment(runId, actor)
          : kind === "live"
            ? liveAbortedComment(runId, actor, stateWas)
            : abortedComment(runId, actor);
      await ctx?.backlog.addComment(run.taskId, text, COMMENT_AUTHOR);
    } catch (err) {
      this.options.log?.(`could not comment the abort on ${run.taskId} for run ${runId}: ${describe(err)}`);
    }
    return fresh;
  }

  /**
   * Sends a run back to the agent with the human's comment. A run that waits for review (awaiting-human,
   * no open question) gets a fix round that acts on the comment; a run that waits for plan approval gets a
   * new version of its plan made from the comment and parks in awaiting-plan again. The comment is
   * recorded as a `send_back` decision (time and actor) and as a comment on the task. A send back never
   * counts against review.maxFixRounds. Refuses any other state, an empty comment and a run with an open
   * question (answer it with reply), and changes nothing then. Throws SendBackError.
   */
  async sendBack(runId: number, comment: string, actor: string): Promise<void> {
    const { store } = this.options;
    if (this.stopping) throw new SendBackError(SEND_BACK_ERROR_CODE.stopping, "the engine is shutting down");
    const text = comment.trim();
    let planVersion: number | undefined;
    let round: number | undefined;
    store.transaction(() => {
      const run = store.getRun(runId);
      if (!run) throw new SendBackError(SEND_BACK_ERROR_CODE.notFound, `run ${runId} does not exist`);
      if (text.length === 0) throw new SendBackError(SEND_BACK_ERROR_CODE.emptyComment, "the comment is empty");
      if (run.state === RUN_STATE.awaitingPlan) {
        planVersion = this.planVersions(runId).length + 1;
        store.addDecision({ runId, kind: SEND_BACK_DECISION_KIND, comment: sendBackDecisionComment(text) });
        store.appendEvent({
          projectId: run.projectId,
          taskId: run.taskId,
          kind: RUN_PLAN_REVISION_EVENT,
          payload: { runId, actor, version: planVersion, comment: text, lastStepId: store.listSteps(runId).at(-1)?.id ?? 0 },
        });
        this.setRunState(runId, RUN_STATE.plan);
      } else if (run.state === RUN_STATE.awaitingHuman) {
        if (hasReplyableQuestion(store, run)) {
          throw new SendBackError(SEND_BACK_ERROR_CODE.openQuestion, `run ${runId} is waiting for a reply to an agent question`);
        }
        store.addDecision({ runId, kind: SEND_BACK_DECISION_KIND, comment: sendBackDecisionComment(text) });
        try {
          round = this.startRound(runId, STEP_ROLE.fix, {
            source: FIX_SOURCE.human,
            statementIds: openFixProblems(this.reviewStatements(runId), run.round).map((p) => p.ref),
            comment: text,
          });
          store.addStatements(runId, null, round, [
            { kind: STATEMENT_KIND.note, title: OPERATOR_SEND_BACK_TITLE(round), body: text, author: STATEMENT_AUTHOR.operator, next: null, data: { source: OPERATOR_SEND_BACK_SOURCE } },
          ]);
        } catch (err) {
          if (err instanceof RoundError) throw new SendBackError(SEND_BACK_ERROR_CODE.notSendable, err.message);
          throw err;
        }
      } else {
        throw new SendBackError(
          SEND_BACK_ERROR_CODE.notSendable,
          `run ${runId} is ${run.state}; only a run waiting for plan approval or for review can be sent back`,
        );
      }
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: RUN_SENT_BACK_EVENT,
        payload: { runId, actor, comment: text, ...(planVersion === undefined ? { round } : { planVersion }) },
      });
    });
    const run = store.getRun(runId)!;
    try {
      const project = store.getProject(run.projectId);
      const ctx = project && (await this.options.resolveProject(project));
      await ctx?.backlog.addComment(
        run.taskId,
        planVersion === undefined ? sentBackComment(runId, actor, round!, text) : planSentBackComment(runId, actor, planVersion, text),
        COMMENT_AUTHOR,
      );
    } catch (err) {
      this.options.log?.(`could not comment the send back on ${run.taskId} for run ${runId}: ${describe(err)}`);
    }
    this.kick();
  }

  /**
   * Starts a fix round for the conflict a refused merge hit. The run must be awaiting-human with no open
   * question and its newest step must be a merge step that refused for a conflict. The current tip of the
   * run's target branch is merged into the run branch in the worktree, leaving the conflict markers, and a
   * fix round with source `conflict` starts with the conflicted files and the operator's optional comment.
   * The round is not counted against review.maxFixRounds. When the fresh merge is clean (the conflict is gone)
   * the merge is kept and a verify round starts instead. A merge left in progress by an earlier attempt that
   * stopped before the round started is reused. Throws ResolveConflictsError and changes nothing then.
   */
  async resolveMergeConflicts(runId: number, comment: string, actor: string): Promise<{ round: number; outcome: "fix" | "verify" }> {
    if (this.stopping) throw new ResolveConflictsError(RESOLVE_CONFLICTS_ERROR_CODE.stopping, "the engine is shutting down");
    if (this.resolvingConflicts.has(runId)) {
      throw new ResolveConflictsError(RESOLVE_CONFLICTS_ERROR_CODE.busy, `run ${runId} is already starting a merge conflict fix`);
    }
    this.resolvingConflicts.add(runId);
    try {
      return await this.startConflictResolution(runId, comment.trim(), actor);
    } finally {
      this.resolvingConflicts.delete(runId);
    }
  }

  /** Throws unless the run waits in awaiting-human with no open question after a merge that refused for a conflict. */
  private requireConflictRefusal(run: Run | undefined, runId: number): Run {
    const { store } = this.options;
    if (!run) throw new ResolveConflictsError(RESOLVE_CONFLICTS_ERROR_CODE.notFound, `run ${runId} does not exist`);
    const newest = store.listSteps(runId).at(-1);
    const output = newest && newest.role === STEP_ROLE.merge && newest.state === STEP_STATE.done ? (store.getStepOutput(newest.id) as MergeStepOutput | undefined) : undefined;
    if (run.state !== RUN_STATE.awaitingHuman || output?.status !== "refused" || output.reason !== MERGE_REFUSAL.conflict) {
      throw new ResolveConflictsError(RESOLVE_CONFLICTS_ERROR_CODE.notConflicted, `run ${runId} is not waiting after a merge refused for a conflict`);
    }
    if (hasReplyableQuestion(store, run)) {
      throw new ResolveConflictsError(RESOLVE_CONFLICTS_ERROR_CODE.openQuestion, `run ${runId} is waiting for a reply to an agent question`);
    }
    return run;
  }

  /** The newest merge step's refusal of the run, if its output is one. */
  private latestMergeRefusal(run: Run): MergeRefusal | undefined {
    const output = this.options.store.latestStepOutput(run.id, STEP_ROLE.merge, STEP_STATE.done) as MergeStepOutput | undefined;
    return output?.status === "refused" ? output : undefined;
  }

  /** Puts a worktree back to the commit it had before a merge this engine started: aborts a merge in progress, then resets to that commit. */
  private async undoMerge(worktreePath: string, head: string): Promise<void> {
    try {
      if (await mergeInProgress(worktreePath)) await git(worktreePath, ["merge", "--abort"]);
      if (head) await git(worktreePath, ["reset", "--hard", head]);
    } catch (err) {
      this.options.log?.(`could not undo the merge in ${worktreePath}: ${describe(err)}`);
    }
  }

  private async startConflictResolution(runId: number, text: string, actor: string): Promise<{ round: number; outcome: "fix" | "verify" }> {
    const { store } = this.options;
    const run = this.requireConflictRefusal(store.getRun(runId), runId);
    const project = store.getProject(run.projectId);
    const ctx = project && (await this.options.resolveProject(project));
    if (!ctx || !run.worktreePath || !run.branch) {
      throw new ResolveConflictsError(RESOLVE_CONFLICTS_ERROR_CODE.mergeFailed, `the project or worktree of run ${runId} is not available`);
    }
    const target = this.targetOf(run, ctx);
    let merge: SyncMergeResult;
    const worktreePath = run.worktreePath;
    // A merge already in progress is an earlier attempt's: it is reused and never undone here.
    let madeMerge = false;
    let headBefore = "";
    try {
      if (await mergeInProgress(worktreePath)) {
        const pending = await unmergedPaths(worktreePath);
        const listed = (this.latestMergeRefusal(run)?.files ?? []);
        merge = { status: "conflict", baseTip: await mergeHeadSha(worktreePath), files: pending.length > 0 ? pending : listed };
      } else {
        headBefore = (await git(worktreePath, ["rev-parse", "HEAD"])).trim();
        madeMerge = true;
        merge = await mergeBaseIntoBranch({ worktreePath, targetBranch: target, message: syncMergeMessage(target, run.branch) });
      }
    } catch (err) {
      if (madeMerge) await this.undoMerge(worktreePath, headBefore);
      throw new ResolveConflictsError(RESOLVE_CONFLICTS_ERROR_CODE.mergeFailed, describe(err));
    }
    const files = merge.status === "conflict" ? merge.files : [];
    let round: number;
    try {
      store.transaction(() => {
      const fresh = this.requireConflictRefusal(store.getRun(runId), runId);
      if (fresh.round !== run.round) {
        throw new ResolveConflictsError(RESOLVE_CONFLICTS_ERROR_CODE.notConflicted, `run ${runId} changed while its merge conflict fix was starting`);
      }
      const brought = merge.status !== "unchanged" || merge.baseTip !== run.baseSha;
      store.updateRun(runId, { baseSha: merge.baseTip });
      if (brought) {
        store.appendEvent({
          projectId: run.projectId,
          taskId: run.taskId,
          kind: ENGINE_EVENT.syncMerged,
          payload: { runId, round: run.round + 1, to: merge.baseTip },
        });
      }
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: RUN_CONFLICT_RESOLVE_EVENT,
        payload: { runId, actor, round: run.round + 1, to: merge.baseTip, files, ...(text ? { comment: text } : {}) },
      });
      try {
        if (merge.status === "conflict") {
          round = this.startRound(runId, STEP_ROLE.fix, {
            source: FIX_SOURCE.conflict,
            own: [factoryFixNoteRow(FIX_SOURCE.conflict, refusedMergeFixText(target, files, target !== ctx.config.baseBranch))],
            ...(text ? { comment: text } : {}),
          });
          if (text) {
            store.addStatements(runId, null, round, [
              { kind: STATEMENT_KIND.note, title: OPERATOR_RESOLVE_CONFLICTS_TITLE(round), body: text, author: STATEMENT_AUTHOR.operator, next: null, data: { source: OPERATOR_RESOLVE_CONFLICTS_SOURCE } },
            ]);
          }
        } else {
          round = this.startRound(runId, STEP_ROLE.verify);
        }
      } catch (err) {
        if (err instanceof RoundError) {
          throw new ResolveConflictsError(
            err.code === ROUND_ERROR_CODE.stopping ? RESOLVE_CONFLICTS_ERROR_CODE.stopping : RESOLVE_CONFLICTS_ERROR_CODE.busy,
            err.message,
          );
        }
        throw err;
      }
      });
    } catch (err) {
      if (madeMerge) await this.undoMerge(worktreePath, headBefore);
      throw err;
    }
    try {
      await ctx.backlog.addComment(
        run.taskId,
        merge.status === "conflict" ? conflictResolveComment(runId, actor, round!, files, text || undefined) : conflictResolveCleanComment(runId, actor, round!, text || undefined),
        COMMENT_AUTHOR,
      );
    } catch (err) {
      this.options.log?.(`could not comment the merge conflict fix on ${run.taskId} for run ${runId}: ${describe(err)}`);
    }
    this.kick();
    return { round: round!, outcome: merge.status === "conflict" ? "fix" : "verify" };
  }

  /** The finished plan steps of the run, oldest first; the Nth is plan version N. */
  planVersions(runId: number): Step[] {
    return this.options.store.listSteps(runId).filter((s) => s.role === STEP_ROLE.plan && s.state === STEP_STATE.done);
  }

  /** The id of the last step that existed when the run's plan was last sent back, or 0 when it never was: plan steps up to it belong to earlier versions. */
  private planBoundary(run: Run): number {
    const last = this.latestRunEvent(run, RUN_PLAN_REVISION_EVENT)?.payload as { lastStepId?: number } | undefined;
    return last?.lastStepId ?? 0;
  }

  /** The send back the run's plan step is revising for, with the version it replaces; undefined for the first version. */
  private pendingPlanRevision(run: Run): PlanRevision | undefined {
    const event = this.latestRunEvent(run, RUN_PLAN_REVISION_EVENT)?.payload as { version?: number; comment?: string } | undefined;
    if (event?.version === undefined || event.comment === undefined) return undefined;
    const previous = this.options.store
      .listSteps(run.id)
      .filter((s) => s.role === STEP_ROLE.plan && s.state === STEP_STATE.done && s.id <= this.planBoundary(run))
      .at(-1);
    const plan = previous ? planStepOutputSchema.safeParse(this.options.store.getStepOutput(previous.id)) : undefined;
    if (!plan?.success) return undefined;
    return {
      version: event.version - 1,
      comment: event.comment,
      specSummary: plan.data.specSummary,
      planAnswers: plan.data.planAnswers,
      implementationPlan: plan.data.implementationPlan,
      verificationPlan: verificationPlanMarkdown(plan.data),
      criteriaChanges: plan.data.criteriaChanges,
    };
  }

  /**
   * Approves a run that waits for the human: records the decision (time and actor), puts the run in
   * `merging` and starts the engine, whose loop merges the run branch into base and closes the task.
   * Refuses a run in any other state, and one that waits for the reply to an agent question, and
   * changes nothing then. Throws ApproveError.
   */
  async approveRun(runId: number, actor: string): Promise<void> {
    const { store } = this.options;
    if (this.stopping) throw new ApproveError(APPROVE_ERROR_CODE.stopping, "the engine is shutting down");
    store.transaction(() => {
      const run = store.getRun(runId);
      if (!run) throw new ApproveError(APPROVE_ERROR_CODE.notFound, `run ${runId} does not exist`);
      if (run.state !== RUN_STATE.awaitingHuman) {
        throw new ApproveError(APPROVE_ERROR_CODE.notAwaitingHuman, `run ${runId} is ${run.state}, not ${RUN_STATE.awaitingHuman}`);
      }
      if (hasReplyableQuestion(store, run)) {
        throw new ApproveError(APPROVE_ERROR_CODE.openQuestion, `run ${runId} is waiting for a reply to an agent question`);
      }
      store.addDecision({ runId, kind: "approve", comment: approveDecisionComment(actor) });
      store.addStatements(
        runId,
        null,
        run.round,
        openThreads(store.listStatements(runId)).map((t) => ({
          kind: STATEMENT_KIND.verdict,
          title: APPROVED_OPEN_TITLE,
          replyTo: [t.ref],
          status: THREAD_STATUS.approvedWhileOpen,
          author: STATEMENT_AUTHOR.operator,
        })),
      );
      this.setRunState(runId, RUN_STATE.merging);
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: RUN_APPROVED_EVENT,
        payload: { runId, actor },
      });
    });
    this.kick();
  }

  /**
   * Approves the plan of a run in awaiting-plan: records the decision (time and actor), puts the run in
   * `claimed` and starts the engine, whose loop claims the task and goes on to implement. The task gets a
   * comment that lists the plan's context paths missing from the worktree; they do not refuse the approval.
   * Refuses a run in any other state and changes nothing then. Throws ApprovePlanError.
   */
  async approvePlan(runId: number, actor: string): Promise<void> {
    const { store } = this.options;
    if (this.stopping) throw new ApprovePlanError(APPROVE_PLAN_ERROR_CODE.stopping, "the engine is shutting down");
    store.transaction(() => {
      const run = store.getRun(runId);
      if (!run) throw new ApprovePlanError(APPROVE_PLAN_ERROR_CODE.notFound, `run ${runId} does not exist`);
      if (run.state !== RUN_STATE.awaitingPlan) {
        throw new ApprovePlanError(APPROVE_PLAN_ERROR_CODE.notAwaitingPlan, `run ${runId} is ${run.state}, not ${RUN_STATE.awaitingPlan}`);
      }
      store.addDecision({ runId, kind: APPROVE_PLAN_DECISION_KIND, comment: approvePlanDecisionComment(actor) });
      this.writePlanStepShoulds(run);
      this.setRunState(runId, RUN_STATE.claimed);
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: RUN_PLAN_APPROVED_EVENT,
        payload: { runId, actor },
      });
    });
    const run = store.getRun(runId)!;
    try {
      const project = store.getProject(run.projectId);
      const ctx = project && (await this.options.resolveProject(project));
      const plan = planStepOutputSchema.safeParse(store.latestStepOutput(runId, STEP_ROLE.plan, STEP_STATE.done));
      await ctx?.backlog.addComment(run.taskId, planApprovedComment(runId, actor, plan.success ? plan.data.missingContext : [], plan.success ? plan.data.rejectedContext : [], plan.success ? plan.data.criteriaChanges : undefined), COMMENT_AUTHOR);
    } catch (err) {
      this.options.log?.(`could not comment the plan approval on ${run.taskId} for run ${runId}: ${describe(err)}`);
    }
    this.kick();
  }

  /**
   * Writes one should per scenario step of the run's latest done plan step, once per plan step. A plan stored without
   * scenarios (made before they were returned as a list) gets none.
   */
  private writePlanStepShoulds(run: Run): void {
    const { store } = this.options;
    const planStep = store.listSteps(run.id).filter((s) => s.role === STEP_ROLE.plan && s.state === STEP_STATE.done).at(-1);
    if (!planStep || store.hasPlanStepShoulds(run.id, planStep.id)) return;
    const plan = planStepOutputSchema.safeParse(store.getStepOutput(planStep.id));
    if (!plan.success || plan.data.scenarios.length === 0) return;
    store.addStatements(run.id, null, run.round, planStepShouldRows(plan.data, planStep.id));
  }

  /** Every event of this kind written for the run, newest first (the order the store lists them in). */
  private runEvents(run: Run, kind: string): { payload: Record<string, unknown> }[] {
    return this.options.store
      .listEvents({ projectId: run.projectId, taskId: run.taskId })
      .filter((e) => e.kind === kind && (e.payload as { runId?: number }).runId === run.id)
      .map((e) => ({ payload: e.payload as Record<string, unknown> }));
  }

  /** The newest event of this kind written for the run, if any. The store lists events newest first. */
  private latestRunEvent(run: Run, kind: string): { payload: Record<string, unknown> } | undefined {
    return this.runEvents(run, kind).at(0);
  }

  /** The first event of this kind written for the run, if any (the store lists events newest first, so this is the last in the list). */
  private runEvent(run: Run, kind: string): { payload: Record<string, unknown> } | undefined {
    return this.runEvents(run, kind).at(-1);
  }

  /**
   * The merge step of an approved run: merges the run branch into base and closes the task. It ends
   * in state done either way and saves a MergeStepOutput. A refusal, including `merge-failed` for an
   * error the step hit, puts the run back to awaiting-human with a comment on the task; a merge marks
   * the run done. Only an engine stop leaves the run in `merging`, with the step interrupted.
   */
  private async merge(runId: number, ctx: EngineProject): Promise<void> {
    const { store } = this.options;
    const outcome = await this.step(runId, STEP_ROLE.merge, RUN_STATE.merging, async (step) => {
      let result: { output: MergeStepOutput; problems: string[] };
      try {
        result = await this.mergeAndClose(runId, ctx);
      } catch (err) {
        if (err instanceof EngineAborted || this.abort?.signal.aborted) throw err;
        result = { output: mergeFailure(err), problems: [] };
      }
      store.saveStepOutput(step.id, result.output);
      return result;
    });
    if (outcome.output.status === "refused") {
      await this.returnRefusedMerge(runId, ctx, outcome.output);
      return;
    }
    store.updateRun(runId, { outcome: mergedOutcome(outcome.output.mergeSha, outcome.problems) });
    this.setRunState(runId, RUN_STATE.done);
  }

  /** Puts a run whose merge was refused back to awaiting-human and comments the refusal on the task when the project's backlog is available. */
  private async returnRefusedMerge(runId: number, ctx: EngineProject | undefined, refusal: MergeRefusal): Promise<void> {
    const run = this.options.store.getRun(runId)!;
    this.setRunState(runId, RUN_STATE.awaitingHuman);
    const { reason, detail, files } = refusal;
    if (!ctx) {
      this.options.log?.(`merge of run ${runId} refused (${reason}): ${detail}`);
      return;
    }
    try {
      await ctx.backlog.addComment(run.taskId, mergeRefusedComment(runId, reason, detail, files), COMMENT_AUTHOR);
    } catch (err) {
      this.options.log?.(`could not comment the merge refusal on ${run.taskId} for run ${runId}: ${describe(err)}`);
    }
  }

  /**
   * Refuses the merge of a run whose merge step could not start (for example its project does not
   * resolve): a merge step of its own saves a `merge-failed` refusal and the run returns to awaiting-human.
   * An engine stop ends it quietly and leaves the run in `merging`.
   */
  private async failMergeStep(runId: number, message: string, ctx?: EngineProject): Promise<void> {
    const { store } = this.options;
    const output = mergeFailure(new Error(message));
    try {
      await this.step(runId, STEP_ROLE.merge, RUN_STATE.merging, async (step) => {
        store.saveStepOutput(step.id, output);
      });
    } catch (err) {
      if (err instanceof EngineAborted || this.abort?.signal.aborted) return;
      throw err;
    }
    await this.returnRefusedMerge(runId, ctx, output);
  }

  /**
   * Merges the run branch (unless an earlier attempt already did, which the run's merged event shows)
   * and then closes the task. Each part records an event when it finishes, so a restart picks up where
   * the last attempt stopped and never makes a second merge commit or close commit. Close-out problems
   * after the merge are returned, not thrown: base already has the work.
   */
  private async mergeAndClose(runId: number, ctx: EngineProject): Promise<{ output: MergeStepOutput; problems: string[] }> {
    const { store, factoryHome } = this.options;
    const run = store.getRun(runId)!;
    if (!run.branch || !run.worktreePath) throw new BlockRun(`run ${runId} has no branch and worktree to merge`);
    const branch = run.branch;
    const baseBranch = ctx.config.baseBranch;
    const targetBranch = this.targetOf(run, ctx);
    const problems: string[] = [];
    let task: TaskDetail | undefined;
    try {
      task = await ctx.backlog.getTask(run.taskId);
    } catch (err) {
      this.options.log?.(`could not read ${run.taskId} for the merge of run ${runId}: ${describe(err)}`);
    }

    const tests: { ran: boolean; log: string | undefined } = { ran: false, log: undefined };
    const earlier = this.runEvent(run, ENGINE_EVENT.merged);
    let mergeSha: string;
    if (!earlier) {
      const unsaved = await listUncommittedChanges(run.worktreePath!);
      if (unsaved.length > 0) {
        return {
          output: { status: "refused", reason: MERGE_REFUSAL.uncommittedChanges, detail: MERGE_DETAIL.uncommittedChanges(unsaved), files: unsaved },
          problems,
        };
      }
    }
    if (earlier) {
      mergeSha = earlier.payload.mergeSha as string;
      tests.ran = earlier.payload.testsRan === true;
      tests.log = typeof earlier.payload.testLog === "string" ? earlier.payload.testLog : undefined;
    } else {
      const budgets = { ...this.options.budgets, ...ctx.config.budgets };
      const result = await mergeRun({
        mainCheckout: ctx.path,
        factoryHome,
        branch,
        targetBranch,
        baseBranch,
        message: mergeCommitMessage(run.taskId, task?.title),
        checkMerged: async ({ worktreePath, mergeSha }) => {
          const outcome = await runMergeTests({
            mainCheckout: ctx.path,
            worktreePath,
            factoryHome,
            runId,
            copyFiles: ctx.config.worktree.copyFiles,
            setup: ctx.config.worktree.setup,
            envAllow: ctx.config.worktree.envAllow,
            env: this.options.env,
            tests: ctx.config.verify.tests,
            timeoutMs: minutesToMs(budgets.perStepMinutes),
            ...(this.abort ? { signal: this.abort.signal } : {}),
          });
          tests.ran = outcome.ran;
          tests.log = outcome.log;
          if (outcome.ran && outcome.check.passed) {
            store.appendEvent({
              projectId: run.projectId,
              taskId: run.taskId,
              kind: ENGINE_EVENT.mergeTested,
              payload: { runId, mergeSha, ...(outcome.log ? { testLog: outcome.log } : {}) },
            });
          }
          return outcome.check;
        },
      });
      const refused = (reason: MergeStepOutput & { status: "refused" }): { output: MergeStepOutput; problems: string[] } => ({
        output: reason,
        problems,
      });
      switch (result.status) {
        case "conflict":
          return refused({ status: "refused", reason: MERGE_REFUSAL.conflict, detail: MERGE_DETAIL.conflict(result.files), files: result.files });
        case "checks-failed":
          return refused({
            status: "refused",
            reason: MERGE_REFUSAL.testsFailed,
            detail: result.detail,
            ...(tests.log ? { testLog: tests.log } : {}),
          });
        case "waiting":
          if (result.reason === "target-checked-out") {
            return refused({
              status: "refused",
              reason: MERGE_REFUSAL.targetCheckedOut,
              detail: MERGE_DETAIL.targetCheckedOut(targetBranch, result.worktree),
            });
          }
          return refused({
            status: "refused",
            reason: result.reason === "main-not-on-base" ? MERGE_REFUSAL.mainNotOnBase : MERGE_REFUSAL.localChanges,
            detail:
              result.reason === "main-not-on-base"
                ? MERGE_DETAIL.mainNotOnBase(result.currentBranch, baseBranch)
                : result.detail || MERGE_DETAIL.localChanges,
          });
        case "merged":
          mergeSha = result.mergeSha;
          if (!result.checked) tests.ran = false;
          break;
        case "up-to-date":
          mergeSha = await findMergeCommit({ mainCheckout: ctx.path, targetBranch, branch, limit: MERGE_COMMIT_SEARCH_LIMIT });
          {
            const tested = this.runEvents(run, ENGINE_EVENT.mergeTested).filter((e) => e.payload.mergeSha === mergeSha).at(-1);
            tests.ran = tested !== undefined;
            tests.log = typeof tested?.payload.testLog === "string" ? tested.payload.testLog : undefined;
          }
          break;
      }
      if (!tests.ran) tests.log = undefined;
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: ENGINE_EVENT.merged,
        payload: { runId, mergeSha, upToDate: result.status === "up-to-date", testsRan: tests.ran, ...(tests.log ? { testLog: tests.log } : {}) },
      });
    }

    const feature = run.featureBranch ? await this.finishFeature(run, ctx, mergeSha, problems) : undefined;
    let subtasks: { id: string; title: string }[] | undefined;
    if (run.featureBranch) {
      try {
        subtasks = (await this.subtasksOf(run.taskId, ctx)).map(({ id, title }) => ({ id, title }));
      } catch (err) {
        problems.push(`listing the subtasks: ${describe(err)}`);
      }
    }
    const closeSha = await this.closeTask(
      run,
      ctx,
      task,
      { mergeSha, targetBranch, testsRan: tests.ran, testLog: tests.log, feature, subtasks },
      problems,
    );
    if (run.worktreePath) {
      try {
        await removeRunWorktree({ mainCheckout: ctx.path, worktreePath: run.worktreePath, branch });
      } catch (err) {
        problems.push(`removing the worktree: ${describe(err)}`);
      }
    }
    return {
      output: {
        status: "merged",
        mergeSha,
        targetBranch,
        closeSha,
        testsRan: tests.ran,
        ...(tests.log ? { testLog: tests.log } : {}),
        ...(problems.length > 0 ? { closeOutProblems: problems } : {}),
      },
      problems,
    };
  }

  /**
   * Deletes the parent's feature branch when the merge contains its tip, or keeps it and records the
   * commits the merge lacks. The outcome is stored as an event, so a restart reads it instead of
   * repeating the deletion; a branch already deleted counts as finished.
   */
  private async finishFeature(
    run: Run,
    ctx: EngineProject,
    mergeSha: string,
    problems: string[],
  ): Promise<{ featureBranch: string; status: string; unmerged?: string[] } | undefined> {
    const featureBranch = run.featureBranch!;
    const earlier = this.runEvent(run, ENGINE_EVENT.featureBranchFinished);
    if (earlier) return earlier.payload as { featureBranch: string; status: string; unmerged?: string[] };
    try {
      const result = await finishFeatureBranch({
        mainCheckout: ctx.path,
        featureBranch,
        mergeSha,
        limit: FEATURE_UNMERGED_LIST_LIMIT,
      });
      const outcome = { featureBranch, ...result };
      this.options.store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: ENGINE_EVENT.featureBranchFinished,
        payload: { runId: run.id, ...outcome },
      });
      return outcome;
    } catch (err) {
      problems.push(`closing the feature branch ${featureBranch}: ${describe(err)}`);
      return undefined;
    }
  }

  /**
   * After a merge: checks the criteria and DoD items the stored evidence shows as passed, writes the
   * final summary and a comment, sets the task to done and commits the task file alone as `Close <task>`.
   * The writes are skipped when an earlier attempt finished them, the commit when an earlier attempt made
   * it. Returns the close commit, or null when there was nothing to commit.
   */
  private async closeTask(
    run: Run,
    ctx: EngineProject,
    task: TaskDetail | undefined,
    merged: {
      mergeSha: string;
      targetBranch: string;
      testsRan: boolean;
      testLog: string | undefined;
      feature?: { featureBranch: string; status: string; unmerged?: string[] } | undefined;
      subtasks?: { id: string; title: string }[] | undefined;
    },
    problems: string[],
  ): Promise<string | null> {
    const { store } = this.options;
    const closed = this.runEvent(run, ENGINE_EVENT.closed);
    if (closed) return typeof closed.payload.closeSha === "string" ? closed.payload.closeSha : null;
    if (!task) {
      problems.push(`${run.taskId} could not be read`);
      return null;
    }
    if (!this.runEvent(run, ENGINE_EVENT.closeWritten)) {
      const attempt = async (what: string, write: () => Promise<{ status: string }>): Promise<void> => {
        try {
          const result = await write();
          if (result.status !== "applied") problems.push(`${what} was held because the main checkout is not on ${ctx.config.baseBranch}`);
        } catch (err) {
          problems.push(`${what}: ${describe(err)}`);
        }
      };
      // A run with statement rows is ticked from the effective status of each should; an older run from its stored results.
      const passed = store.hasShoulds(run.id)
        ? passedItemNumbersFromStatements(store.listStatements(run.id), task, run.round)
        : passedItemNumbers(store.listEvidenceResults(run.id), task);
      await attempt("checking items", () => ctx.backlog.checkItems(run.taskId, passed));
      await attempt("final summary", () =>
        ctx.backlog.setFinalSummary(
          run.taskId,
          buildFinalSummary({
            runId: run.id,
            branch: run.branch!,
            mergeSha: merged.mergeSha,
            targetBranch: merged.targetBranch,
            work: this.workSummary(run.id),
            review: this.finalReview(run),
            tests: { ran: merged.testsRan, command: ctx.config.verify.tests, log: merged.testLog },
            ...(merged.subtasks ? { subtasks: merged.subtasks } : {}),
            ...(merged.feature ? { featureBranch: merged.feature.featureBranch, featureStatus: merged.feature.status } : {}),
          }),
        ),
      );
      await attempt("comment", () =>
        ctx.backlog.addComment(
          run.taskId,
          `${mergedComment(run.id, merged.mergeSha, merged.testsRan, merged.targetBranch)}${merged.feature ? `\n${featureBranchComment(merged.feature.featureBranch, merged.feature)}` : ""}`,
          COMMENT_AUTHOR,
        ),
      );
      await attempt("clearing the run label", async () => {
        // Read again: the label changes while the run merges, so the read made at the start of the merge can be stale.
        const current = await ctx.backlog.getTask(run.taskId, { timeoutMs: RUN_LABEL_READ_TIMEOUT_MS });
        const runLabels = current.labels.filter((label) => label.startsWith(RUN_LABEL_PREFIX));
        return ctx.backlog.setLabels(run.taskId, { add: [], remove: runLabels });
      });
      if (task.status !== ctx.config.statusMap.done) {
        await attempt("setting the task done", () => ctx.backlog.setStatus(run.taskId, ctx.config.statusMap.done));
      }
      store.appendEvent({ projectId: run.projectId, taskId: run.taskId, kind: ENGINE_EVENT.closeWritten, payload: { runId: run.id } });
    }
    const followUpPaths = await this.createFollowUps(run, ctx, problems);
    const taskFile = task.path ? (path.isAbsolute(task.path) ? path.relative(ctx.path, task.path) : task.path) : undefined;
    if (!task.path) problems.push(`${run.taskId} has no file path to commit`);
    else if (taskFile!.startsWith("..") || path.isAbsolute(taskFile!)) problems.push(`the task file ${task.path} is outside the main checkout`);
    const commitTaskFile = taskFile !== undefined && !taskFile.startsWith("..") && !path.isAbsolute(taskFile);
    const toCommit = [...(commitTaskFile ? [taskFile] : []), ...followUpPaths];
    if (toCommit.length === 0) return null;
    let closeSha: string | null;
    try {
      closeSha = await commitPaths({
        mainCheckout: ctx.path,
        baseBranch: ctx.config.baseBranch,
        paths: toCommit,
        message: closeCommitMessage(run.taskId),
      });
    } catch (err) {
      problems.push(`committing the task file${followUpPaths.length > 0 ? ` and ${followUpPaths.length} follow-up task file${followUpPaths.length === 1 ? "" : "s"}, which stay uncommitted in the main checkout` : ""}: ${describe(err)}`);
      return null;
    }
    store.appendEvent({ projectId: run.projectId, taskId: run.taskId, kind: ENGINE_EVENT.closed, payload: { runId: run.id, closeSha } });
    return closeSha;
  }

  /**
   * Creates one follow-up task for each Check after merge line the final round's evidence stored, linked to
   * the run's task by a dependency. A line whose task an earlier attempt already created is skipped. Failures
   * go into `problems`. Returns the new task files, relative to the main checkout, for the close commit.
   */
  private async createFollowUps(run: Run, ctx: EngineProject, problems: string[]): Promise<string[]> {
    const { store } = this.options;
    const stored = this.runEvents(run, ENGINE_EVENT.checkAfterMerge).findLast((e) => e.payload.round === run.round);
    const lines = Array.isArray(stored?.payload.lines) ? (stored.payload.lines as { requirements: string[]; check: string }[]) : [];
    const created = new Map<number, string>();
    for (const e of this.runEvents(run, ENGINE_EVENT.followUpCreated)) {
      if (typeof e.payload.index === "number" && typeof e.payload.taskId === "string") created.set(e.payload.index, e.payload.taskId);
    }
    const paths: string[] = [];
    for (const [index, line] of lines.entries()) {
      try {
        let taskId = created.get(index);
        if (taskId === undefined) {
          taskId = (
            await ctx.backlog.createTask({
              title: followUpTitle(line.check),
              description: followUpDescription(line, run.taskId, run.id),
              dependsOn: [run.taskId],
            })
          ).id;
          store.appendEvent({
            projectId: run.projectId,
            taskId: run.taskId,
            kind: ENGINE_EVENT.followUpCreated,
            payload: { runId: run.id, index, taskId },
          });
        }
        const file = (await ctx.backlog.getTask(taskId)).path;
        const relative = !file ? "" : path.isAbsolute(file) ? path.relative(ctx.path, file) : file;
        if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) {
          problems.push(`the follow-up task ${taskId} has no file inside the main checkout to commit`);
          continue;
        }
        paths.push(relative);
      } catch (err) {
        problems.push(`creating a follow-up task for "${line.check}": ${describe(err)}`);
      }
    }
    return paths;
  }

  /** What every finished implement and fix step of the run reported, oldest first; steps without a valid summary are skipped. */
  private workSummary(runId: number): WorkSummary[] {
    const { store } = this.options;
    const summaries: WorkSummary[] = [];
    for (const step of store.listSteps(runId)) {
      if (step.state !== STEP_STATE.done || (step.role !== STEP_ROLE.implement && step.role !== STEP_ROLE.fix)) continue;
      const parsed = fixSummarySchema.safeParse(store.getStepOutput(step.id));
      if (parsed.success) summaries.push({ round: step.round, changed: parsed.data.changed, verified: parsed.data.verified, left: parsed.data.left });
    }
    return summaries;
  }

  /** The review of the run's final round, when it has one. */
  private finalReview(run: Run): { blocking: boolean; summary: string } | undefined {
    const review = this.roundReview(run.id, run.round);
    return review && { blocking: this.reviewBlocks(run.id, run.round, review, { ignoreApproval: true }), summary: review.summary };
  }

  /**
   * The commit the backlog folder is compared with: the newest commit of the target branch the run branch
   * contains. Backlog changes that came in by merging the target branch (by the agent or the sync step)
   * are then not agent edits, whichever of them moved the run's diff base first.
   */
  private async backlogBaseRef(run: Run, ctx: EngineProject): Promise<string> {
    const found = await gitRaw(run.worktreePath!, ["merge-base", "HEAD", `refs/heads/${this.targetOf(run, ctx)}`]);
    const sha = found.stdout.trim();
    return found.code === 0 && sha !== "" ? sha : run.baseSha!;
  }

  /** Reverts agent edits under the backlog folder and comments on them; blocks the run when they cannot be reverted. */
  private async revertBacklogEdits(runId: number, ctx: EngineProject): Promise<void> {
    const { store } = this.options;
    const run = store.getRun(runId)!;

    const check = await checkBacklogUntouched({
      worktreePath: run.worktreePath!,
      baseRef: await this.backlogBaseRef(run, ctx),
      backlogDir: ctx.backlogDir,
    });
    if (!check.clean) {
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: ENGINE_EVENT.backlogReverted,
        payload: { runId, paths: check.paths, reverted: check.reverted },
      });
      if (!check.reverted) {
        throw new BlockRun(`agent changed files under the backlog folder and they could not be reverted: ${check.paths.join(", ")}`);
      }
      await ctx.backlog.addComment(run.taskId, backlogRevertedComment(runId, check.paths), COMMENT_AUTHOR);
    }
  }

  /** After a successful implement session: reverts backlog edits (commenting on them) and appends the summary to the notes. */
  private async recordImplementOutcome(
    runId: number,
    stepSessionId: string | undefined,
    result: SessionResult<ImplementSummary>,
    ctx: EngineProject,
  ): Promise<void> {
    const { store } = this.options;
    const run = store.getRun(runId)!;

    await this.revertBacklogEdits(runId, ctx);

    const sessionId = result.sessionId ?? stepSessionId ?? UNKNOWN_SESSION_ID;
    const output = result.output;
    const notes =
      output?.ok === true
        ? formatSummaryNotes(sessionId, output.value)
        : formatMissingSummaryNotes(sessionId, output && !output.ok ? output.message : undefined, result.resultText);
    try {
      await ctx.backlog.appendNotes(run.taskId, withSessionEndNote(notes, result));
    } catch (err) {
      this.options.log?.(`could not append notes to ${run.taskId} for run ${runId}: ${describe(err)}`);
    }
  }

  /**
   * The evidence step, plain code with no agent session. It captures git and setup output into the
   * evidence folder, stores a result per acceptance criterion, DoD item and check from the latest verify
   * report, writes evidence.md, appends the summary to the task notes and hands the task to review.
   * Rerunning it after an interruption replaces what the earlier attempt wrote.
   */
  private async runEvidence(runId: number, ctx: EngineProject): Promise<void> {
    const { store } = this.options;
    const run = store.getRun(runId)!;
    const fromRows = store.hasShoulds(runId);
    if (store.listSteps(runId, run.round).some((s) => s.role === STEP_ROLE.evidence && s.state === STEP_STATE.done)) {
      // The step's rows committed but the page may not have been written: write it when the round's file is missing.
      if (fromRows) {
        const root = await trustedEvidenceFolder(this.options.factoryHome, runId, run.round);
        if (!(await pathExists(path.join(root, EVIDENCE_FILE)))) await this.writeEvidenceFromRows(runId, ctx);
      }
      this.setRunState(runId, RUN_STATE.awaitingHuman);
      return;
    }
    const project = store.getProject(run.projectId)!;
    await this.step<PageInput>(runId, STEP_ROLE.evidence, RUN_STATE.evidence, async (step) => {
      const root = await trustedEvidenceFolder(this.options.factoryHome, runId, run.round);
      const task: TaskDetail = await ctx.backlog.getTask(run.taskId);
      const captured = await captureFactoryFiles({
        evidenceRoot: root,
        factoryHome: this.options.factoryHome,
        runId,
        worktreePath: run.worktreePath!,
        baseSha: run.baseSha!,
      });
      const { report, status: verify } = this.latestVerifyReport(runId, run.round);
      const prefix = evidencePrefix(run.round);
      const results = await buildEvidenceResults(root, taskItems(task), report, prefix, { worktreePath: run.worktreePath!, baseSha: run.baseSha! });
      const walkthrough = await checkWalkthrough(root, report);
      const plannedMethods = this.plannedMethods(runId);
      if (!fromRows) store.replaceEvidenceResults(runId, results);
      const fixRounds = this.automaticFixRounds(run);
      const finalReview = this.roundReview(runId, run.round);
      const review: ReviewStanding | undefined =
        finalReview && { blocking: this.reviewBlocks(runId, run.round, finalReview), markdown: finalReview.review, problems: finalReview.problems, decisions: finalReview.decisions, fixRounds };
      const markdownInput = {
        task,
        runId,
        projectSlug: project.slug,
        diffStat: captured.diffStat,
        branch: run.branch,
        baseSha: run.baseSha,
        gitLog: captured.gitLog,
        steps: store.listSteps(runId).filter((s) => s.id !== step.id),
        report,
        walkthrough,
        verify,
        capturedFiles: captured.files,
        review,
        baseComparison: this.latestBaseComparison(runId, run.round),
        ...(plannedMethods ? { plannedMethods } : {}),
      };
      // The round's own evidence.md sits in the round's folder, so its links are relative to that folder. A run with
      // statement rows has its page written after this step's rows commit.
      if (!fromRows) {
        await writeEvidenceFile(
          root,
          renderEvidenceMarkdown({
            ...markdownInput,
            results: results.map((r) => ({ ...r, artifacts: r.artifacts.map((a) => a.slice(prefix.length)) })),
          }),
        );
      }
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: ENGINE_EVENT.checkAfterMerge,
        payload: { runId, round: run.round, lines: checkAfterMergeLinesOf({ ...markdownInput, results }) },
      });
      if (!fromRows && run.round !== FIRST_ROUND) {
        await this.writeBundleEvidence(runId, run, (earlierRounds) => renderEvidenceMarkdown({ ...markdownInput, results, linkPrefix: prefix, earlierRounds }));
      }
      if (!this.evidenceNotesWritten(run)) {
        try {
          await ctx.backlog.appendNotes(
            run.taskId,
            formatEvidenceNotes({
              results,
              verify,
              webPort: this.options.webPort(),
              projectSlug: project.slug,
              taskId: run.taskId,
              runId,
              review,
            }),
          );
          store.appendEvent({
            projectId: run.projectId,
            taskId: run.taskId,
            kind: ENGINE_EVENT.evidenceNotesWritten,
            payload: { runId, round: run.round },
          });
        } catch (err) {
          this.options.log?.(`could not append the evidence summary to ${run.taskId} for run ${runId}: ${describe(err)}`);
        }
      }
      await ctx.backlog.setStatus(run.taskId, ctx.config.statusMap.review);
      return {
        report,
        verify,
        review: finalReview,
        results: results.map((r) => ({ ...r, artifacts: r.artifacts.map((a) => a.slice(prefix.length)) })),
        walkthrough,
        baseComparison: markdownInput.baseComparison,
        ...(plannedMethods ? { plannedMethods } : {}),
      };
    }, undefined, (input, step) => {
      const open = openThreads(store.listStatements(runId), { raisedBefore: run.round, throughRound: run.round });
      const { rows, closing } = reconcileOwnProblems(open, factoryRows(input, this.shouldRefs(runId), this.unjudgedShoulds(runId, run.round)), STATEMENT_AUTHOR.factory);
      store.addStatements(runId, step.id, run.round, [...rows, ...closing]);
    });
    if (fromRows) await this.writeEvidenceFromRows(runId, ctx);
    this.setRunState(runId, RUN_STATE.awaitingHuman);
  }

  /**
   * Writes the round's evidence.md from the run's statement rows: the round's own file in its folder and, for a
   * later round, the bundle file in the evidence folder. Everything the page shows besides the rows is read
   * again from the evidence folder and the store, so this can run after the step or after a restart. The bundle
   * is written first, so a round's own file exists only when both were written.
   */
  private async writeEvidenceFromRows(runId: number, ctx: EngineProject): Promise<void> {
    const { store } = this.options;
    const run = store.getRun(runId)!;
    const project = store.getProject(run.projectId)!;
    const task: TaskDetail = await ctx.backlog.getTask(run.taskId);
    const root = await trustedEvidenceFolder(this.options.factoryHome, runId, run.round);
    const captured = await readCapturedFiles(root);
    const evidenceStep = store.listSteps(runId, run.round).filter((s) => s.role === STEP_ROLE.evidence && s.state === STEP_STATE.done).at(-1);
    const { report, status: verify } = this.latestVerifyReport(runId, run.round);
    const finalReview = this.roundReview(runId, run.round);
    const statements = store.listStatements(runId);
    const input = {
      task,
      runId,
      projectSlug: project.slug,
      diffStat: captured.diffStat,
      branch: run.branch,
      baseSha: run.baseSha,
      gitLog: captured.gitLog,
      steps: store.listSteps(runId).filter((s) => s.id !== evidenceStep?.id),
      capturedFiles: captured.files,
      round: run.round,
      verify,
      writeUp: report?.writeUp ?? "",
      baseComparison: this.latestBaseComparison(runId, run.round),
      review: finalReview && { blocking: this.reviewBlocks(runId, run.round, finalReview), markdown: finalReview.review, fixRounds: this.automaticFixRounds(run) },
      plannedMethods: this.plannedMethods(runId),
    };
    if (run.round !== FIRST_ROUND) {
      const prefix = evidencePrefix(run.round);
      await this.writeBundleEvidence(runId, run, (earlierRounds) =>
        renderEvidenceFromStatements({ ...input, artifactPrefix: prefix, linkPrefix: prefix, earlierRounds }, statements),
      );
    }
    await writeEvidenceFile(root, renderEvidenceFromStatements({ ...input, artifactPrefix: "" }, statements));
  }

  /**
   * For a round after the first, writes the evidence folder's own evidence.md (the file the run page
   * shows) as the final round's bundle: its results and files with paths relative to the evidence folder,
   * and links to the earlier rounds. Round 1's evidence.md, when it has one, is kept as round-1-evidence.md.
   */
  private async writeBundleEvidence(
    runId: number,
    run: Run,
    render: (earlierRounds: { round: number; link: string }[]) => string,
  ): Promise<void> {
    const { store } = this.options;
    const bundleRoot = await trustedEvidenceFolder(this.options.factoryHome, runId);
    const rootFile = path.join(bundleRoot, EVIDENCE_FILE);
    const keptFile = path.join(bundleRoot, ROUND_ONE_EVIDENCE_FILE);
    const firstRoundHadEvidence = store
      .listSteps(runId, FIRST_ROUND)
      .some((s) => s.role === STEP_ROLE.evidence && s.state === STEP_STATE.done);
    if (firstRoundHadEvidence && (await pathExists(rootFile)) && !(await pathExists(keptFile))) await rename(rootFile, keptFile);
    const earlierRounds: { round: number; link: string }[] = [];
    for (let round = FIRST_ROUND; round < run.round; round++) {
      if (round === FIRST_ROUND) {
        if (await pathExists(keptFile)) earlierRounds.push({ round, link: ROUND_ONE_EVIDENCE_FILE });
        continue;
      }
      const folder = roundFolderName(round);
      earlierRounds.push({ round, link: (await pathExists(path.join(bundleRoot, folder, EVIDENCE_FILE))) ? `${folder}/${EVIDENCE_FILE}` : `${folder}/` });
    }
    await writeEvidenceFile(bundleRoot, render(earlierRounds));
  }

  /** Whether an earlier attempt of the evidence step already appended this round's summary to the task notes. */
  private evidenceNotesWritten(run: Run): boolean {
    return this.options.store
      .listEvents({ projectId: run.projectId, taskId: run.taskId })
      .some((e) => e.kind === ENGINE_EVENT.evidenceNotesWritten && isEventOfRound(e.payload, run));
  }

  /** The report saved on the newest finished verify step of the run's round, and whether it was there and valid. */
  private latestVerifyReport(runId: number, round: number): { report: VerifyReport | undefined; status: VerifyStatus } {
    const stored = this.options.store.latestStepOutput(runId, STEP_ROLE.verify, STEP_STATE.done, round);
    if (stored === undefined) return { report: undefined, status: VERIFY_STATUS.missing };
    const parsed = storedVerifyReportSchema.safeParse(stored);
    if (parsed.success) {
      const stepShoulds = planStepShoulds(this.options.store.listStatements(runId, { kind: STATEMENT_KIND.should }));
      // A run whose plan has step shoulds is answered by id: the page's walkthrough is rebuilt from those verdicts in plan order.
      const report = stepShoulds.length > 0 ? { ...parsed.data, walkthrough: walkthroughFromStepVerdicts(parsed.data, stepShoulds) } : parsed.data;
      return { report, status: VERIFY_STATUS.ran };
    }
    this.options.log?.(`the verify report of run ${runId} is not valid and was ignored: ${parsed.error.message}`);
    return { report: undefined, status: VERIFY_STATUS.invalid };
  }

  /** The comparison of the round's failing tests with the base commit, when the verify rerun failed and was compared. */
  private latestBaseComparison(runId: number, round: number): BaseComparison | undefined {
    const steps = this.options.store.listSteps(runId, round);
    const verifyId = steps.filter((st) => st.role === STEP_ROLE.verify && st.state === STEP_STATE.done).at(-1)?.id ?? 0;
    const base = steps.filter((st) => st.role === STEP_ROLE.baseTests && st.state === STEP_STATE.done && st.id > verifyId).at(-1);
    if (!base) return undefined;
    const stored = this.options.store.latestStepOutput(runId, STEP_ROLE.baseTests, STEP_STATE.done, round);
    return stored === undefined ? undefined : (stored as BaseComparison);
  }

  /** Moves the run to blocked and tells the task why. Comment failures are logged, not thrown. */
  private async block(runId: number, step: string, reason: string, project: Project | undefined): Promise<void> {
    const { store } = this.options;
    const run = store.getRun(runId)!;
    this.options.logger?.warn(ENGINE_LOG.runBlocked, { ...this.runFields(run), step, reason });
    store.transaction(() => {
      store.updateRun(runId, { outcome: reason });
      this.setRunState(runId, RUN_STATE.blocked);
      store.appendEvent({
        projectId: run.projectId,
        taskId: run.taskId,
        kind: ENGINE_EVENT.blocked,
        payload: { runId, step, reason },
      });
    });
    try {
      const ctx = project && (await this.options.resolveProject(project));
      await ctx?.backlog.addComment(run.taskId, blockedComment(runId, step, reason), COMMENT_AUTHOR);
    } catch (err) {
      this.options.log?.(`could not comment on ${run.taskId} for blocked run ${runId}: ${describe(err)}`);
    }
  }
}

/** What the verify session hands to the check of its test rerun. */
/** The stand-in session result of a verify step that published an already accepted report after a restart. */
const RESTORED_SUBMISSION_RESULT: SessionResult<AgentVerifyReport> = {
  sessionId: null,
  exitSubtype: RESTORED_SUBMISSION_SUBTYPE,
  limitHit: null,
  isError: false,
  error: null,
  resultText: null,
  turns: 0,
  costUsd: null,
};

interface VerifySession {
  evidenceDir: string;
  limits: SessionLimits;
}

/** What differs between the agent steps that may ask the operator a question. */
interface AskableStepSpec<T> {
  role: string;
  /** Run state while the step runs. */
  runState: string;
  /** Runs the session inside the step row's callback. */
  session: (step: Step, input: AskableSession) => Promise<AgentStepOutcome<T>>;
  /** Called inside the transaction that marks the step done, to write what the step's output produced. */
  record?: (result: AgentStepOutcome<T>, step: Step) => void;
}

/** What runAskableStep works out before the session starts. */
interface AskableSession {
  task: TaskDetail;
  evidenceDir: string;
  /**
   * The prompt for this attempt: the operator's reply when the session resumes after a question (with
   * the interruption note when it was also interrupted, and the addendum after it), otherwise
   * `fresh(note)` where the note is set when an earlier attempt was interrupted.
   */
  composePrompt: (fresh: (resumeNote?: string) => string, replyAddendum?: string) => string;
  resumeSessionId: string | undefined;
  limits: SessionLimits;
}

/** What an agent step ended with: questions for the operator, or the session result. */
export type AgentStepOutcome<T> = { kind: "asked"; questions: string[] } | { kind: "result"; result: SessionResult<T> };

/** Thrown by RunEngine.reply when the run cannot take a reply. */
export class ReplyError extends Error {
  constructor(
    readonly code: ReplyErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ReplyError";
  }
}

/** Thrown by RunEngine.startRound when a round cannot start. */
/** What a round that starts from the fix step is given: statements by ref, statements factory writes with the round, and the sender's comment. */
export interface StartFixRound {
  source: FixSource;
  /** Refs of statements already in the run, such as the open problems addressed to fix. */
  statementIds?: readonly string[];
  /** Statements written at the new round with no step, and listed after `statementIds`. */
  own?: readonly NewStatement[];
  comment?: string;
}

export class RoundError extends Error {
  constructor(
    readonly code: RoundErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "RoundError";
  }
}

/** Whether an event payload belongs to the run's current round; events written before rounds existed count as round 1. */
function isEventOfRound(payload: unknown, run: Pick<Run, "id" | "round">): boolean {
  const p = payload as { runId?: number; round?: number };
  return p.runId === run.id && (p.round ?? FIRST_ROUND) === run.round;
}

/** The path prefix of a round's folder inside the evidence folder, such as `round-2/`; empty for round 1. */
function evidencePrefix(round: number): string {
  return round === FIRST_ROUND ? "" : `${roundFolderName(round)}/`;
}

/** The limits a resume can give: turns and minutes for the resumed step only, USD added to the run budget. */
export interface ResumeLimits {
  turns?: number;
  minutes?: number;
  budgetUsd?: number;
}

/** Thrown by RunEngine.resumeRun when the run cannot be resumed or a limit is invalid. */
export class ResumeError extends Error {
  constructor(
    readonly code: ResumeErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ResumeError";
  }
}

function validateResumeLimits(limits: ResumeLimits): void {
  const check = (name: string, value: number | undefined, max: number, integer: boolean): void => {
    if (value === undefined) return;
    if (!Number.isFinite(value) || value <= 0 || (integer && !Number.isInteger(value)) || value > max) {
      throw new ResumeError(RESUME_ERROR_CODE.invalidLimit, `${name} must be ${integer ? "a whole number " : "a number "}above 0 and at most ${max}`);
    }
  };
  check("turns", limits.turns, MAX_RESUME_TURNS, true);
  check("minutes", limits.minutes, MAX_RESUME_MINUTES, false);
  check("budget", limits.budgetUsd, MAX_RESUME_BUDGET_USD, false);
}

function describeResumeLimits(limits: ResumeLimits): string {
  return [
    limits.turns === undefined ? "" : `${limits.turns} turns`,
    limits.minutes === undefined ? "" : `${limits.minutes} minutes`,
    limits.budgetUsd === undefined ? "" : `+$${limits.budgetUsd} budget`,
  ]
    .filter(Boolean)
    .join(", ");
}

/** Thrown by RunEngine.abortRun and retryRun when the run cannot be aborted. */
export class AbortError extends Error {
  constructor(
    readonly code: AbortErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AbortError";
  }
}

/** Thrown by RunEngine.sendBack when the run cannot be sent back. */
export class SendBackError extends Error {
  constructor(
    readonly code: SendBackErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "SendBackError";
  }
}

/** Thrown by RunEngine.resolveMergeConflicts when the conflict fix cannot start. */
export class ResolveConflictsError extends Error {
  constructor(
    readonly code: ResolveConflictsErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ResolveConflictsError";
  }
}

/** Thrown by RunEngine.approvePlan when the run's plan cannot be approved. */
export class ApprovePlanError extends Error {
  constructor(
    readonly code: ApprovePlanErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ApprovePlanError";
  }
}

/** Thrown by RunEngine.approveRun when the run cannot be approved. */
export class ApproveError extends Error {
  constructor(
    readonly code: ApproveErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "ApproveError";
  }
}

/** The refusal saved when the merge step hit an error instead of reaching a verdict. */
function mergeFailure(err: unknown): MergeRefusal {
  return { status: "refused", reason: MERGE_REFUSAL.mergeFailed, detail: describe(err) };
}

/** Thrown inside a step when the engine was stopped; the step ends interrupted and the run stays resumable. */
class EngineAborted extends Error {
  constructor() {
    super("engine stopped");
  }
}

/** The notes with the ended-after-output line added when factory ended the session after its output. */
function withSessionEndNote(notes: string, result: SessionResult): string {
  return result.exitSubtype === FACTORY_ENDED_AFTER_OUTPUT_SUBTYPE ? `${notes}\n\n${ENDED_AFTER_OUTPUT_NOTE}` : notes;
}

/** Why a finished session counts as a failure, or undefined when it succeeded. */
export function failureReason(result: SessionResult): string | undefined {
  if (result.limitHit) return FACTORY_LIMIT_REASONS[result.limitHit] ?? `limit reached: ${result.limitHit}`;
  const sdkLimit = LIMIT_SUBTYPES[result.exitSubtype];
  if (sdkLimit) return sdkLimit;
  if (result.isError) return result.error ?? `session ended with ${result.exitSubtype}`;
  return undefined;
}

async function pathExists(file: string): Promise<boolean> {
  return stat(file).then(
    () => true,
    () => false,
  );
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
