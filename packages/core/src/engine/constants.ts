/** Run states the engine moves a run through. */
export const RUN_STATE = {
  queued: "queued",
  claimed: "claimed",
  worktree: "worktree",
  prepare: "prepare",
  /** The plan agent is working in the run worktree; the task is not claimed yet. */
  plan: "plan",
  /** The plan is done and waits for the operator's approval; the engine does not pick the run up. */
  awaitingPlan: "awaiting-plan",
  implement: "implement",
  fix: "fix",
  /** Merging the base branch into the run branch before verify. */
  sync: "sync",
  verify: "verify",
  review: "review",
  evidence: "evidence",
  /** The human approved; the engine is merging the run branch into base and closing the task. */
  merging: "merging",
  awaitingHuman: "awaiting-human",
  blocked: "blocked",
  aborted: "aborted",
  /** The run's branch is merged into base and its task is closed. */
  done: "done",
} as const;

/** The kinds of run status the operator sees (see run-status.ts); each run state maps to one of them, and awaiting-human splits into several. */
export const RUN_STATUS_KIND = {
  queued: "queued",
  working: "working",
  awaitingPlan: "awaiting-plan",
  question: "question",
  mergeRefused: "merge-refused",
  reviewBlocks: "review-blocks",
  ready: "ready",
  blocked: "blocked",
  aborted: "aborted",
  merged: "merged",
} as const;
export type RunStatusKind = (typeof RUN_STATUS_KIND)[keyof typeof RUN_STATUS_KIND];

/** The status kind of each run state except awaiting-human, which run-status.ts splits by what the run waits for. */
export const RUN_STATE_KIND: Record<Exclude<(typeof RUN_STATE)[keyof typeof RUN_STATE], "awaiting-human">, RunStatusKind> = {
  [RUN_STATE.queued]: RUN_STATUS_KIND.queued,
  [RUN_STATE.claimed]: RUN_STATUS_KIND.working,
  [RUN_STATE.worktree]: RUN_STATUS_KIND.working,
  [RUN_STATE.prepare]: RUN_STATUS_KIND.working,
  [RUN_STATE.plan]: RUN_STATUS_KIND.working,
  [RUN_STATE.awaitingPlan]: RUN_STATUS_KIND.awaitingPlan,
  [RUN_STATE.implement]: RUN_STATUS_KIND.working,
  [RUN_STATE.fix]: RUN_STATUS_KIND.working,
  [RUN_STATE.sync]: RUN_STATUS_KIND.working,
  [RUN_STATE.verify]: RUN_STATUS_KIND.working,
  [RUN_STATE.review]: RUN_STATUS_KIND.working,
  [RUN_STATE.evidence]: RUN_STATUS_KIND.working,
  [RUN_STATE.merging]: RUN_STATUS_KIND.working,
  [RUN_STATE.blocked]: RUN_STATUS_KIND.blocked,
  [RUN_STATE.aborted]: RUN_STATUS_KIND.aborted,
  [RUN_STATE.done]: RUN_STATUS_KIND.merged,
};

/** Run states that end a run; the task carries no run label once its run is in one of them. */
export const RUN_LABEL_TERMINAL_STATES: readonly string[] = [RUN_STATE.done, RUN_STATE.aborted];

/** Prefix of the task label that names the state of the task's open run, such as `factory:plan`. */
export const RUN_LABEL_PREFIX = "factory:";

/** How long a run label write waits for the backlog CLI to read a task before giving up. */
export const RUN_LABEL_READ_TIMEOUT_MS = 10_000;

/** Run states the engine resumes after a restart (the run was mid-flight). */
export const RESUMABLE_RUN_STATES: readonly string[] = [
  RUN_STATE.claimed,
  RUN_STATE.worktree,
  RUN_STATE.prepare,
  RUN_STATE.plan,
  RUN_STATE.implement,
  RUN_STATE.fix,
  RUN_STATE.sync,
  RUN_STATE.verify,
  RUN_STATE.review,
  RUN_STATE.evidence,
  RUN_STATE.merging,
];

/** Step states. A step left `running` or `interrupted` in the store is an interrupted step. */
export const STEP_STATE = {
  running: "running",
  done: "done",
  failed: "failed",
  interrupted: "interrupted",
  /** The agent asked the operator a question and ended its turn; the step resumes after the reply. */
  asked: "asked",
} as const;

/** Step roles recorded in the steps table. */
export const STEP_ROLE = {
  claim: "claim",
  worktree: "worktree",
  prepare: "prepare",
  /** The plan agent's step; it saves a PlanStepOutput on the step row. */
  plan: "plan",
  implement: "implement",
  /** Resumes the implement session with a review's blocking findings or a human's comment. */
  fix: "fix",
  /** Merges the base branch into the run branch in the worktree before verify; it saves a SyncOutput on the step row. */
  sync: "sync",
  /** Merges the base branch into the run branch after claim and before the first implement, so a plan approved long after it was made is implemented on the current base; it saves a SyncOutput on the step row. */
  baseSync: "base-sync",
  /** The verify agent's step; it saves its report on the step row for the evidence step to read. */
  verify: "verify",
  /** The reviewer's step; it saves its review on the step row for the evidence step and the run page. */
  review: "review",
  /** The small agent that reruns the verify step's failing tests on the base commit; it saves a BaseComparison on the step row. */
  baseTests: "base-tests",
  /** Factory's own run of the project's verify.tests command before the verify session; it saves a TestRunResult on the step row. */
  testRun: "test-run",
  evidence: "evidence",
  /** Merges the run branch into base after an approve and closes the task; it saves a MergeStepOutput on the step row. */
  merge: "merge",
} as const;

/** Event kinds the engine appends. */
export const ENGINE_EVENT = {
  stateChanged: "run.stateChanged",
  blocked: "run.blocked",
  backlogReverted: "run.backlogReverted",
  prepareFinished: "run.prepareFinished",
  /** The evidence step appended its summary to the task notes; keeps a rerun from appending it again. */
  evidenceNotesWritten: "run.evidenceNotesWritten",
  /** The worktree state the verify step compares against; stored once, by the run's first verify attempt. */
  verifyBaseline: "run.verifyBaseline",
  /** Verify called submit_report; the payload has the run, round, step, attempt, outcome and a few short reasons, never the report. Counts the step's submissions across restarts. */
  verifySubmission: "run.verifySubmission",
  /** A new round began; the payload names the run, the round and the role it starts from. */
  roundStarted: "run.roundStarted",
  /** The sync step merged the base branch into the run branch (cleanly or with conflicts); the payload has the run, the round and the base commit merged. Lets a restart rerun the setup commands the merge called for. */
  syncMerged: "run.syncMerged",
  /** Base now contains the run branch; the payload has the run, the merge commit and whether the branch was already merged. Written once, so a restart does not merge again. */
  merged: "run.merged",
  /** The merge commit's tests ran and passed; the payload has the run, the merge commit and the test log, so a restart after the fast-forward still knows the tests ran. */
  mergeTested: "run.mergeTested",
  /** The task's close-out writes (checked items, final summary, comment, done status) were all attempted, whether or not each succeeded; keeps a restart from repeating them. */
  closeWritten: "run.closeWritten",
  /** The evidence step stored the round's Check after merge lines (possibly none); the payload has the run, the round and the lines. The merge close-out reads the newest one for the run's round. */
  checkAfterMerge: "run.checkAfterMerge",
  /** The merge close-out created the follow-up task for one Check after merge line; the payload has the run, the line's index and the new task id. Keeps a restart from creating it again. */
  followUpCreated: "run.followUpCreated",
  /** The feature branch close-out ran (deleted, already gone, or kept with unmerged commits); the payload has the run and the outcome. Keeps a restart from repeating it. */
  featureBranchFinished: "run.featureBranchFinished",
  /** The close-out commit step finished; the payload has the commit (null when there was nothing to commit). */
  closed: "run.closed",
} as const;

/** Roles a new round can start from (the pipeline steps before the evidence step); more are added as the steps exist. */
export const ROUND_START_ROLES: readonly string[] = [STEP_ROLE.fix, STEP_ROLE.verify];

/** Where the text a fix step acts on came from: the reviewer or a failing verify test rerun (both automatic rounds, counted together against review.maxFixRounds), a human's send-back comment, or a conflict the sync step left in the worktree (the last two are not counted). */
export const FIX_SOURCE = { review: "review", verify: "verify", human: "human", conflict: "conflict" } as const;
export type FixSource = (typeof FIX_SOURCE)[keyof typeof FIX_SOURCE];

/** The title of the statement factory writes when it starts a fix round from a failing test rerun or a merge conflict. */
export const FIX_NOTE_TITLE: Readonly<Record<FixSource, string>> = {
  review: "Open problems from the review",
  verify: "The test command fails on this change",
  human: "Operator send-back",
  conflict: "The merge with the base branch has conflicts",
};

/** Error codes of RunEngine.startRound. */
export const ROUND_ERROR_CODE = {
  notFound: "not-found",
  stopping: "stopping",
  badRole: "bad-role",
  notStartable: "not-startable",
  missingFixInput: "missing-fix-input",
} as const;
export type RoundErrorCode = (typeof ROUND_ERROR_CODE)[keyof typeof ROUND_ERROR_CODE];

/** Author recorded on comments factory adds to tasks. */
export const COMMENT_AUTHOR = "factory";

/** The agent steps that can stop and ask the operator a question. */
export const ASKABLE_STEP_ROLES: readonly string[] = [STEP_ROLE.plan, STEP_ROLE.implement, STEP_ROLE.fix, STEP_ROLE.verify];

/** The run state a reply puts the run in, so the asked step resumes: the state named for the step's role. */
export const RUN_STATE_FOR_ROLE: Readonly<Record<string, string>> = {
  [STEP_ROLE.plan]: RUN_STATE.plan,
  [STEP_ROLE.implement]: RUN_STATE.implement,
  [STEP_ROLE.fix]: RUN_STATE.fix,
  [STEP_ROLE.verify]: RUN_STATE.verify,
};

/** Verify may submit its report this many times in all (the first submission included) before the run blocks. */
export const MAX_VERIFY_SUBMISSIONS = 3;
/** A verify submission event and log line carry at most this many `path: reason` strings. */
export const MAX_LOGGED_SUBMISSION_REASONS = 5;
/** How a submit_report call ended. `accepted` and `rejected` count against MAX_VERIFY_SUBMISSIONS. */
export const VERIFY_SUBMISSION_OUTCOME = {
  accepted: "accepted",
  rejected: "rejected",
  exhausted: "exhausted",
  refusedSafety: "refused-safety",
  duplicate: "duplicate",
} as const;
export type VerifySubmissionOutcome = (typeof VERIFY_SUBMISSION_OUTCOME)[keyof typeof VERIFY_SUBMISSION_OUTCOME];
/** How a submission that was accepted relates to the earlier ones of the step: first try, or after at least one rejection. */
export const VERIFY_SUBMISSION_PATH = { firstPass: "first-pass", recovery: "recovery" } as const;

/** What the submit_report tool says besides the error list. */
export const SUBMISSION_MESSAGE = {
  accepted: "Accepted. The report is recorded. End your turn now and do not call this tool again.",
  rejected: (remaining: number): string =>
    `Not accepted; nothing was recorded. Correct every error listed (change only your report, or gather more evidence in the evidence folder) and call ${SUBMIT_REPORT_TOOL} again. ${remaining} submission${remaining === 1 ? "" : "s"} remain${remaining === 1 ? "s" : ""}.`,
  lastRejected:
    "Not accepted, and no submissions remain. End your turn now. Factory blocks the run and shows the operator these errors.",
  notCorrectable:
    "Not accepted, and a new submission cannot change that: the cause is a factory-owned input, such as the saved test log. End your turn now. Factory blocks the run and tells the operator.",
  exhausted: "No submissions remain for this step. Nothing was recorded. End your turn now.",
  alreadyAccepted: "A report was already accepted for this step. Nothing was changed. End your turn now.",
  worktreeChanged:
    "Not accepted: the worktree changed during this session, which verify may not do. No correction is possible and nothing was recorded. End your turn now.",
  stopping: "Factory is stopping or this run was aborted, so the report was not taken. End your turn now.",
} as const;

/** The prompt line for a verify session that resumes after earlier submissions of the same step. */
export const submissionsUsedNote = (used: number): string =>
  `Submissions already used for this step: ${used} of ${MAX_VERIFY_SUBMISSIONS}. Rejected ones recorded nothing; submit the corrected report through \`${SUBMIT_REPORT_TOOL}\`.`;

/** exitSubtype of the stand-in result when a restart publishes an already accepted report without a new session. */
export const RESTORED_SUBMISSION_SUBTYPE = "factory_restored_submission";

/** An agent step is attempted at most this many times (first run plus reruns) before the run is blocked. */
export const MAX_STEP_ATTEMPTS = 3;

/** SDK result subtypes that mean a limit ended the session. */
export const LIMIT_SUBTYPES: Readonly<Record<string, string>> = {
  error_max_turns: "turn limit reached (max turns)",
  error_max_budget_usd: "budget limit reached (max budget)",
};

export const FACTORY_LIMIT_REASONS: Readonly<Record<string, string>> = {
  wall_clock: "factory wall-clock limit reached",
  turns: "factory turn limit reached",
};

const MS_PER_MINUTE = 60_000;
export const minutesToMs = (minutes: number): number => Math.round(minutes * MS_PER_MINUTE);

/** Comment templates. */
export const claimComment = (version: string, runId: number, startingStep: string): string =>
  `executor: factory ${version}\nrun: ${runId}\nstarting: ${startingStep}`;

/** The plan agent's verdict on the task's existing implementation plan. */
export const PLAN_VERDICT = { none: "none", sufficient: "sufficient", insufficient: "insufficient" } as const;
export type PlanVerdict = (typeof PLAN_VERDICT)[keyof typeof PLAN_VERDICT];

/** Built-in tools the plan session gets: read-only, so it cannot change the worktree. */
export const PLAN_TOOLS: readonly string[] = ["Read", "Grep", "Glob"];

/** Why the plan step blocked the run. */
export const PLAN_BLOCK = {
  noPlan: (detail?: string): string => `the plan session did not return a valid plan${detail ? ` (${detail})` : ""}`,
} as const;

/** Why the claim step blocked the run on the approved acceptance criteria changes. */
export const CRITERIA_BLOCK = {
  held: (branch: string): string =>
    `the approved acceptance criteria changes are held because the main checkout is on ${branch}, not its base branch; put it back on the base branch and resume the run`,
} as const;

/** Why RunEngine.approvePlan refused. */
export const APPROVE_PLAN_ERROR_CODE = {
  notFound: "not-found",
  notAwaitingPlan: "not-awaiting-plan",
  stopping: "stopping",
} as const;
export type ApprovePlanErrorCode = (typeof APPROVE_PLAN_ERROR_CODE)[keyof typeof APPROVE_PLAN_ERROR_CODE];

/** Event kind appended when an awaiting-plan run's plan is approved. */
export const RUN_PLAN_APPROVED_EVENT = "run.planApproved";

/**
 * Event kind appended when a run's plan step first starts. Its payload records whether the task was already in the
 * active status then (a retried run's task is), because an active task only counts as approving the plan when
 * the operator moved it there after planning began.
 */
export const RUN_PLAN_STARTED_EVENT = "run.planStarted";

/** The actor recorded when the operator approves a plan by moving the task to the active status in Backlog. */
export const BACKLOG_ACTOR = "backlog";

/** Decision kind recording who approved a plan. */
export const APPROVE_PLAN_DECISION_KIND = "approve-plan";

/** Decision comment recording who approved a plan. */
export const approvePlanDecisionComment = (actor: string): string => `plan approved by ${actor}`;

/** Comment on the task saying a plan was approved and by whom; lists the context paths the plan named that are missing from the worktree and those that were left out as unusable. */
export const planApprovedComment = (
  runId: number,
  actor: string,
  missingContext: readonly string[],
  rejectedContext: readonly { path: string; reason: string }[] = [],
  criteriaChanges?: {
    remove: readonly { number: number; text: string }[];
    amend?: readonly { number: number; text: string; newText: string }[];
    add: readonly string[];
  },
): string =>
  [
    "executor: factory",
    `run: ${runId}`,
    `plan: approved by ${actor}`,
    ...(missingContext.length > 0 ? ["missing context paths:", ...missingContext.map((p) => `- ${p}`)] : []),
    ...(rejectedContext.length > 0 ? ["rejected context paths:", ...rejectedContext.map((r) => `- ${r.path} (${r.reason})`)] : []),
    ...(criteriaChanges && criteriaChanges.add.length > 0 ? ["acceptance criteria proposed to add:", ...criteriaChanges.add.map((a) => `- ${a}`)] : []),
    ...(criteriaChanges?.amend && criteriaChanges.amend.length > 0 ? ["acceptance criteria proposed to amend:", ...criteriaChanges.amend.map((a) => `- ${a.number}. ${a.text} -> ${a.newText}`)] : []),
    ...(criteriaChanges && criteriaChanges.remove.length > 0 ? ["acceptance criteria proposed to remove:", ...criteriaChanges.remove.map((r) => `- ${r.number}. ${r.text}`)] : []),
  ].join("\n");

/** Comment on the task listing proposed criteria changes that were left out at approval because the task's criteria no longer match. */
export const criteriaNotAppliedComment = (
  runId: number,
  rejected: readonly { number: number; text: string; newText?: string; reason: string }[],
): string =>
  [
    "executor: factory",
    `run: ${runId}`,
    "acceptance criteria changes not applied (the task's criteria changed after the plan was made):",
    ...rejected.map((r) => `- ${r.number}. ${r.text}${r.newText !== undefined ? ` -> ${r.newText}` : ""} (${r.reason})`),
  ].join("\n");

/** The text factory writes into the task's Implementation Plan for an approved plan: the implementation plan and the verification plan under their own headings. */
export const approvedPlanText = (implementationPlan: string, verificationPlan: string): string =>
  `### Implementation plan\n\n${implementationPlan.trim()}\n\n### Verification plan\n\n${verificationPlan.trim()}`;

/** Block reason when the sync before implement stops on conflicts. */
export const baseSyncConflictReason = (files: readonly string[]): string =>
  `merging the base branch into the run branch before implement stopped on conflicts: ${files.join(", ") || "no files listed"}`;

/** Comment on the task when a run's plan is ready and waits for the operator's approval. */
export const planAwaitingComment = (runId: number): string =>
  `executor: factory\nrun: ${runId}\nplan: waiting for approval`;

export const blockedComment = (runId: number, step: string, reason: string): string =>
  `executor: factory\nrun: ${runId}\nblocked: ${step}\nreason: ${reason}`;

export const INTERRUPTED_NOTE =
  "The previous turn of this step was interrupted. Run `git status` to check for partial edits before continuing. Files you already saved in the evidence folder may exist: check before you write one again.";

/** Notes block recording the approved plan's context paths that were missing from the worktree when implement started. */
export const missingContextNotes = (runId: number, missing: readonly string[]): string =>
  [`Implement, run ${runId}: context paths from the approved plan missing from the worktree:`, ...missing.map((p) => `- ${p}`)].join("\n");

/** Per-run output layout under the factory home: `<home>/runs/<run id>/prepare/<NN>-setup.log`. */
export const RUNS_DIR = "runs";
export const PREPARE_DIR = "prepare";
/** Folder under `<home>/runs/<run id>/` that holds a run's evidence. */
export const EVIDENCE_DIR = "evidence";
/** The first round of a run; its evidence stays directly in the evidence folder. */
export const FIRST_ROUND = 1;
/** Rounds after the first keep their evidence in `<evidence folder>/round-<n>/`. */
export const roundFolderName = (round: number): string => `round-${round}`;
export const prepareLogName = (index: number): string => `${String(index + 1).padStart(2, "0")}-setup.log`;

/** Evidence step: layout of the evidence folder and the text factory stores in it. */
export const EVIDENCE_FILE = "evidence.md";
/** Folder inside the evidence folder that holds what factory captured itself. */
export const FACTORY_CAPTURE_DIR = "factory";
export const GIT_LOG_FILE = "git-log.txt";
export const DIFF_STAT_FILE = "diffstat.txt";
/** `git status --porcelain` of the worktree, so uncommitted changes are visible. */
export const GIT_STATUS_FILE = "git-status.txt";
/** What the verify report may not cite as its own evidence: factory writes and replaces these. */
export const RESERVED_ARTIFACT_NOTE = "the name is reserved for factory";
/** How the schema tells the verify agent about the names factory reserves. */
export const RESERVED_NAMES_DESCRIPTION = `Do not save or cite ${EVIDENCE_FILE} or anything under ${FACTORY_CAPTURE_DIR}/: factory writes and replaces them`;
/** How a verify report stands when the evidence step reads it. */
export const VERIFY_STATUS = { ran: "ran", missing: "missing", invalid: "invalid" } as const;
export type VerifyStatus = (typeof VERIFY_STATUS)[keyof typeof VERIFY_STATUS];
/** Folder inside the capture folder that holds copies of the prepare step's setup logs. */
export const CAPTURED_PREPARE_DIR = "prepare";
/** Note stored for an acceptance criterion, DoD item or check the verify report left out. */
export const NO_RESULT_NOTE = "no result reported";
/** Text stored for a report entry that names an acceptance criterion or DoD item the task does not have. */
export const UNMATCHED_ITEM_TEXT = "(no such item in the task)";
/** Note on a report entry for an item the task does not have; keeps what the agent claimed. */
export const UNMATCHED_ITEM_NOTE = (claimed: string, note: string): string =>
  `the task has no such item (the report claimed ${claimed}${note ? `: ${note}` : ""})`;

/** Host and URL pattern of the run page in the factory web app, used in links written to task notes. */
export const WEB_APP_HOST = "127.0.0.1";
export const runPageUrl = (webPort: number, projectSlug: string, taskId: string, runId: number): string =>
  `http://${WEB_APP_HOST}:${webPort}/p/${encodeURIComponent(projectSlug)}/t/${encodeURIComponent(taskId)}?run=${runId}`;

/** A single worktree.setup command is killed and the run blocked after this long. */
export const SETUP_COMMAND_TIMEOUT_MS = 15 * 60_000;

/** Grace between the timeout kill of a setup command and giving up on its output streams. */
export const SETUP_KILL_GRACE_MS = 2_000;

/** Heading of the notes block and the summary fields appended after a finished implement step. */
export const notesSessionHeading = (sessionId: string): string => `Session ${sessionId}:`;
export const UNKNOWN_SESSION_ID = "unknown";

export const backlogRevertedComment = (runId: number, paths: readonly string[]): string =>
  `executor: factory\nrun: ${runId}\nreverted: changes the agent made under the backlog folder\npaths:\n${paths.map((p) => `- ${p}`).join("\n")}`;

/** Name of the factory-provided MCP server and of the tool agents call to ask the operator a question. */
export const OPERATOR_QUESTION_SERVER = "factory";
export const OPERATOR_QUESTION_TOOL = "ask_operator";
export const OPERATOR_QUESTION_TOOL_DESCRIPTION =
  "Ask the human operator a question when you hit a material decision, an unexpected scope change or a missing precondition. After calling this tool, end your turn.";
export const OPERATOR_QUESTION_ARG_DESCRIPTION = "The question for the operator, with the context needed to answer it";

/** Tool result telling the agent to stop; the reply arrives as its next message. */
export const OPERATOR_QUESTION_RECORDED_TEXT =
  "Your question was recorded. End your turn now; the operator's reply will be your next message. If a structured summary is required, give it with `left` saying you are waiting on the operator.";

/** The factory tool verify calls to hand in its report. Factory validates it at once and answers with the errors to correct. */
export const SUBMIT_REPORT_TOOL = "submit_report";
export const SUBMIT_REPORT_TOOL_DESCRIPTION = `Submit your verify report. Factory checks it at once and answers \`accepted: true\` (end your turn then) or \`accepted: false\` with every error found: its path, the reason and what to correct. Fix only the report and call this tool again; you have ${MAX_VERIFY_SUBMISSIONS} submissions in all. Every field below is required except \`testRun\`. The report is the arguments of this call.`;
/** The tool is advertised with the report's fields so the model sees the schema; every call still reaches factory's own validation, which counts it. */
export const SUBMIT_REPORT_FIELD_NOTE = "Part of the verify report; factory validates it after the call and reports every error with its path.";

/** The factory tool that runs a check command and saves its log with the command and exit code. */
export const SAVE_CHECK_TOOL = "save_check";
export const SAVE_CHECK_TOOL_DESCRIPTION =
  "Run a check command (tests, typecheck, lint) in the worktree through factory and save its output as a log file in the evidence folder. Factory writes the command first and the exit code last, so an empty output is still distinguishable from a check that never ran. Returns the exit code.";
export const SAVE_CHECK_COMMAND_DESCRIPTION = "The shell command to run, as you would type it";
export const SAVE_CHECK_LOG_DESCRIPTION = "Name of the log file to write, relative to the evidence folder (for example typecheck.log)";
/** A saved check command is stopped after this long. */
export const SAVE_CHECK_TIMEOUT_MS = 30 * 60_000;
/** A check log whose last line starts like this records the command's exit code (runSetupCommand writes it). */
export const CHECK_LOG_EXIT_PREFIX = "[exit code: ";
/** The first line of a check log starts like this, followed by the command. */
export const CHECK_LOG_COMMAND_PREFIX = "$ ";
export const EMPTY_LOG_NOTE = "not reported: the log is empty and records neither the command nor its exit code";

/** Folder under the run's folder where the temporary worktree at the base commit is made. */
export const BASE_WORKTREE_DIR = "base-worktree";
/** Prefix of the evidence-folder logs the base-tests agent saves. */
export const BASE_LOG_PREFIX = "base-";
/** The base-tests session is a small agent: it gets at most this many turns and this long. */
export const BASE_TESTS_MAX_TURNS = 40;
export const BASE_TESTS_WALL_CLOCK_MS = 20 * 60_000;
export const BASE_TESTS_NO_REPORT_NOTE = "the base-tests agent reported nothing for this test";

/** How a failing test of the verify rerun compares with the run's base commit. */
export const FAILURE_STATUS = { alreadyFailing: "already failing on base", new: "new", notChecked: "not checked on base" } as const;
export type FailureStatus = (typeof FAILURE_STATUS)[keyof typeof FAILURE_STATUS];

/** Event kind appended when the operator replies to a run's open question. */
export const RUN_REPLIED_EVENT = "run.replied";

/** Prompt that resumes an asked step with the operator's reply. */
export const replyPrompt = (reply: string): string => `The operator replied to your question:\n\n${reply}`;

/** Comment on the task listing the questions an agent asked. */
export const questionComment = (runId: number, questions: readonly string[]): string =>
  questions.length === 1
    ? `executor: factory\nrun: ${runId}\nquestion: ${questions[0]}`
    : `executor: factory\nrun: ${runId}\nquestions:\n${questions.map((q, i) => `${i + 1}. ${q}`).join("\n")}`;

/** Comment on the task carrying the operator's reply. */
export const replyComment = (runId: number, reply: string): string => `executor: factory\nrun: ${runId}\nreply: ${reply}`;

/** Why RunEngine.reply refused. */
export const REPLY_ERROR_CODE = {
  notFound: "not-found",
  notWaiting: "not-waiting",
  noOpenQuestion: "no-open-question",
  emptyReply: "empty-reply",
  stopping: "stopping",
} as const;
export type ReplyErrorCode = (typeof REPLY_ERROR_CODE)[keyof typeof REPLY_ERROR_CODE];

/** Why RunEngine.abort or RunEngine.retry refused. */
export const ABORT_ERROR_CODE = {
  notFound: "not-found",
  notBlocked: "not-blocked",
  stopping: "stopping",
} as const;
export type AbortErrorCode = (typeof ABORT_ERROR_CODE)[keyof typeof ABORT_ERROR_CODE];

/** Event kinds appended when a blocked run is aborted, and when it is retried (the fresh run's id is in the payload). */
export const RUN_ABORTED_EVENT = "run.aborted";
export const RUN_RETRIED_EVENT = "run.retried";

/** Comment on the task saying a run was aborted, and by whom. */
export const abortedComment = (runId: number, actor: string): string =>
  `executor: factory\nrun: ${runId}\naborted by: ${actor}`;

/** Comment on the task saying a blocked run was aborted and a fresh run was queued in its place. */
export const retriedComment = (runId: number, actor: string, newRunNumber: number): string =>
  `executor: factory\nrun: ${runId}\naborted by: ${actor}\nretry: run ${newRunNumber} queued`;

/** Comment on the task saying an awaiting-plan run was aborted; the task stays in its ready status. */
export const planAbortedComment = (runId: number, actor: string): string =>
  `executor: factory\nrun: ${runId}\nplan: aborted by ${actor}`;

/** Decision comment recording who aborted a run. */
export const abortDecisionComment = (actor: string): string => `aborted by ${actor}`;

/** exitSubtype of a session whose structured final output could not be produced. */
export const STRUCTURED_OUTPUT_FAILURE_SUBTYPE = "error_max_structured_output_retries";

/** Blocked reason that keeps the questions the agent asked before it failed readable on the task. */
export const blockedWithQuestionsReason = (reason: string, questions: readonly string[]): string =>
  `${reason}\nunanswered questions:\n${questions.map((q, i) => `${i + 1}. ${q}`).join("\n")}`;

/** Name of the dev server's log inside the evidence folder (not a reserved name, so the report may cite it). */
export const DEV_SERVER_LOG_FILE = "dev-server.log";

/** The verify prompt includes the diff against base up to this many characters; the agent can run git diff for the rest. */
export const VERIFY_DIFF_MAX_CHARS = 60_000;

/** The block reason lists at most this many changed paths. */
export const MAX_REPORTED_CHANGED_PATHS = 20;

/** File in the run's evidence folder that holds the implementer's plan as it was before coding. */
export const VERIFICATION_PLAN_FILE = "verification-plan.md";

/** Files in the evidence folder that cannot stand as the test rerun's transcript: factory or the implementer wrote them. */
export const NOT_A_TRANSCRIPT: readonly string[] = [DEV_SERVER_LOG_FILE, VERIFICATION_PLAN_FILE];

/** Log of factory's first run of verify.tests in a round; a later run in the same round uses testRunLogName. */
export const TEST_RUN_LOG_FILE = "test-run.log";

/** Log name of factory's n-th run (1-based) of verify.tests in a round: test-run.log, then test-run-2.log, and so on. */
export const testRunLogName = (n: number): string => (n <= 1 ? TEST_RUN_LOG_FILE : `test-run-${n}.log`);

/** Matches the log names testRunLogName gives; verify may not write to them. */
export const TEST_RUN_LOG_PATTERN = /^test-run(-\d+)?\.log$/;

/** Why the verify step blocked the run, as it reads on the task. */
export const VERIFY_BLOCK = {
  noSubmission: (used: number): string =>
    `the verify session ended without an accepted report: it never called ${SUBMIT_REPORT_TOOL}${used > 0 ? ` after ${used} rejected submission${used === 1 ? "" : "s"}` : ""}. Free text, fenced JSON and structured output are not read as a report`,
  submissionsRejected: (used: number, max: number, problems: readonly string[]): string =>
    `the verify report was not accepted after ${used} of ${max} submissions; the last rejection: ${problems.join("; ")}`,
  submissionRejectedFinal: (problems: readonly string[]): string => `the verify report was rejected and cannot be corrected by resubmitting: ${problems.join("; ")}`,
  worktreeChanged: (paths: readonly string[], more: number): string =>
    `verify changed the worktree, which it may not (it may write only to the evidence folder). The changes may come from the agent, the test rerun or the dev server: ${paths.join(", ")}${more > 0 ? ` and ${more} more` : ""}`,
  testCommandMismatch: (ran: string, configured: string): string =>
    `factory's test run recorded \`${ran}\`, but verify.tests is now \`${configured}\``,
  testTranscriptEmpty: (cited: string): string => `the test rerun transcript "${cited}" is empty`,
  testRunCouldNotStart: (command: string, log: string): string =>
    `factory could not run verify.tests \`${command}\`: the command did not start or was killed before it exited (log: ${log} in the run's evidence folder)`,
  testRunTimedOut: (command: string, timeoutMs: number, log: string): string =>
    `factory's run of verify.tests \`${command}\` timed out after ${timeoutMs} ms (log: ${log} in the run's evidence folder)`,
  testRunLogUnusable: (command: string, log: string, why: string): string =>
    `factory ran verify.tests \`${command}\` but its log ${log} is not usable: ${why}`,
  testRunLogChanged: (log: string): string =>
    `the factory test log ${log} changed during the verify step; verify may not edit it`,
  testTranscriptNotAllowed: (cited: string): string => `the test rerun transcript "${cited}" is a file factory or the implementer wrote`,
  noReport: (failure: string | undefined): string =>
    `the verify session did not return a valid report${failure ? ` (${failure})` : ""}`,
  testRunMissing: (command: string): string => `verify.tests is set (${command}) but factory has no test run recorded for this round`,
  testFailuresNotListed: (command: string, exitCode: number): string =>
    `the test rerun \`${command}\` exited with code ${exitCode} and the report lists no failing tests (testRun.failures), so none could be compared with the base commit`,
  testFailureNotInTranscript: (names: readonly string[]): string =>
    `failing tests listed in testRun.failures do not appear in the transcript: ${names.join(", ")}`,
  newTestFailures: (command: string, exitCode: number, newFailures: readonly string[]): string =>
    `the test rerun \`${command}\` exited with code ${exitCode}; failing now and not shown to fail on the base commit: ${newFailures.join(", ")}`,
  baseTestsNoReport: (failure: string | undefined): string => `the base-tests session did not return a valid report${failure ? ` (${failure})` : ""}`,
  baseTestsAsked: (questions: readonly string[]): string => `the base-tests agent asked a question instead of checking the tests: ${questions.join(" / ")}`,
  baseTestsFailed: (message: string): string => `could not rerun the failing tests on the base commit: ${message}`,
  testRunFailed: (command: string, exitCode: number): string => `the test rerun \`${command}\` exited with code ${exitCode}`,
  testsStillFail: (command: string, exitCode: number, rounds: number, newFailures: readonly string[]): string =>
    `${
      rounds === 0
        ? `the test rerun \`${command}\` exited with code ${exitCode} and automatic fix rounds are turned off (review.maxFixRounds is 0)`
        : `the tests still fail after ${rounds} fix round${rounds === 1 ? "" : "s"}: the test rerun \`${command}\` exited with code ${exitCode}`
    }; failing now and not shown to fail on the base commit: ${newFailures.join(", ")}`,
  testTranscript: (cited: string, reason: string): string => `the test rerun transcript "${cited}" is not usable: ${reason}`,
  devServer: (message: string): string => `the dev server did not start: ${message}`,
  noDriveGuidance: (missing: string): string =>
    `the repo gives verify no documented way to drive the real app: ${missing}. Add a verification skill under ${VERIFICATION_SKILL_DIR}, or instructions in CLAUDE.md or AGENTS.md, or set verify.app.instructions in the project config`,
  agentFoundNoGuidance: (detail: string): string =>
    `the verify agent found no documented way to drive the real app${detail ? `: ${detail}` : ""}. Add a verification skill under ${VERIFICATION_SKILL_DIR}, or instructions in CLAUDE.md or AGENTS.md`,
} as const;

/** The fix text for a failing test rerun lists at most this many failing test names. */
export const VERIFY_FIX_MAX_TEST_NAMES = 30;

/** The fix text for a failing test rerun includes at most this many characters of output (the tail of it when it comes from the saved log). */
export const VERIFY_FIX_EXCERPT_MAX_CHARS = 4_000;

/** Where the repo keeps skills that tell an agent how to verify its app. */
export const VERIFICATION_SKILL_DIR = ".claude/skills";
/** Name of a skill's definition file inside its folder. */
export const SKILL_FILE = "SKILL.md";
/** Repo files whose instructions can tell verify how to drive the app. */
export const GUIDANCE_FILES = ["CLAUDE.md", "AGENTS.md"] as const;

/** The status vocabulary of a verify report entry (evidence-presentation.md, Coverage). */
export const REQUIREMENT_STATUSES = ["pass", "fail", "not met", "not reported", "not applicable", "flaky", "reason wrong", "qualified pass"] as const;
export type RequirementStatus = (typeof REQUIREMENT_STATUSES)[number];
/** Statuses that claim the requirement is met and so need proof. */
export const CLAIMS_MET: readonly RequirementStatus[] = ["pass", "qualified pass"];
/** Statuses stored as a pass: a claim of met, or a requirement that does not apply. */
export const STORED_AS_PASS: readonly RequirementStatus[] = ["pass", "qualified pass", "not applicable"];
/** How a result was shown (evidence-presentation.md, Coverage). */
export const PROOF_METHODS = ["observed", "test", "read", "none"] as const;
export type ProofMethod = (typeof PROOF_METHODS)[number];
/** How strongly each method shows user-visible behavior; a pass by a method weaker than the plan's is weak. */
export const METHOD_STRENGTH: Readonly<Record<ProofMethod, number>> = { observed: 3, test: 2, read: 1, none: 0 };
/** What the walkthrough says for a plan step that verify gave no verdict for. */
export const NOT_REPORTED_STEP_TEXT = "verify gave no verdict for this step";
/** Severity of an agent decision, on the design's three-level scale. */
export const DECISION_SEVERITIES = ["red", "yellow", "green"] as const;
export type DecisionSeverity = (typeof DECISION_SEVERITIES)[number];
export const DECISION_DOT: Readonly<Record<DecisionSeverity, string>> = { red: "🔴", yellow: "🟡", green: "🟢" };
/** The evidence page's scorecard (evidence-presentation.md, Scorecard). */
export const SCORECARD_CELLS = ["Correctness", "Completeness", "Verification", "Compliance"] as const;
export type ScorecardCell = (typeof SCORECARD_CELLS)[number];
export const SCORECARD_DECISIONS_CELL = "Agent decisions";
/** What a scorecard cell says when none of its items is a problem. */
export const SCORECARD_CLEAN_TEXT: Readonly<Record<ScorecardCell, string>> = {
  Correctness: "no bugs found",
  Completeness: "all criteria met in full",
  Verification: "all results shown",
  Compliance: "all items met",
};
export const SCORECARD_NO_DECISIONS_TEXT = "none";
/** A problem title in a scorecard cell is cut to this many characters. */
export const SCORECARD_TITLE_MAX_CHARS = 60;
/** A requirement's text in a label is cut to this many characters. */
export const REQUIREMENT_NAME_MAX_CHARS = 60;
/** The separator in a decisions count and between a problem's title and its requirements. */
export const PAGE_DOT_SEPARATOR = " · ";
/** The headings of the problem groups on the evidence page. */
export const PROBLEM_GROUP_HEADINGS = {
  "wrong or missing": "Wrong or missing",
  incomplete: "Incomplete",
  "unobserved or weakly checked": "Unobserved or weakly checked",
} as const;
/** The heading of the Problems group for open problems addressed to the operator, listed before the others. */
export const OPERATOR_PROBLEMS_HEADING = "Waiting for the operator";
export const PROBLEMS_INTRO = "Proposed fixes have not been made. Adopt them in a send-back, or leave them.";
export const NO_REQUIREMENT_TEXT = "no requirement";
export const DECISIONS_INTRO = "These are in the change as built. Overrule any you disagree with.";
export const DECISION_NOT_ASKED_FOR = "Not asked for.";
/** The walkthrough scenario that counts as the main user flow: the first one in the approved plan. */
export const MAIN_FLOW_SCENARIO_INDEX = 0;
/** A proof excerpt in the coverage table is cut to this many characters. */
export const PROOF_QUOTE_MAX_CHARS = 500;
export const EVIDENCE_DETAILS_SUMMARY = "Verifier and reviewer narrative, steps and cost, files";

/** Note added when a diff hunk cited as proof is checked. */
export const HUNK_DROPPED_NOTE = (label: string, reason: string): string => `diff hunk ${label} dropped: ${reason}`;
export const NO_PROOF_NOTE = "reported as pass but cites no valid artifact or diff hunk";
/** What a walkthrough step with a missing frame file says it needed to show. */
export const FRAME_DROPPED_NOTE = (cited: string, reason: string): string => `frame "${cited}" dropped: ${reason}`;

/** Built-in tools the review session gets: read-only, so it cannot change the worktree. */
export const REVIEW_TOOLS: readonly string[] = ["Read", "Grep", "Glob"];

/** The review prompt includes the diff up to this many characters; the reviewer can read the files for the rest. */
export const REVIEW_DIFF_MAX_CHARS = VERIFY_DIFF_MAX_CHARS;

/** The review prompt includes the verify write-up up to this many characters. */
export const REVIEW_VERIFY_WRITEUP_MAX_CHARS = 20_000;

export const REVIEW_BLOCK = {
  sameModel: (model: string): string =>
    `the review model "${model}" is the same as the implement model; set models.review to a different model`,
  noReview: (detail?: string): string => `the review session did not return a valid review${detail ? ` (${detail})` : ""}`,
};

/** Notes line giving the review flag. */
export const reviewNotesHeading = (runId: number, blocking: boolean, model: string): string =>
  `Review of run ${runId} by ${model}: ${blocking ? "blocks merging" : "nothing blocks merging"}`;

/** Name of the preserved first-round bundle once a later round replaces the root evidence.md. */
export const ROUND_ONE_EVIDENCE_FILE = "round-1-evidence.md";

/** Evidence text for the review's standing at the end of the run. */
export const REVIEW_STANDING = {
  blocksAfterRounds: (rounds: number): string =>
    `The review still blocks merging after ${rounds} automatic fix round${rounds === 1 ? "" : "s"}.`,
  blocksNoRounds: "The review blocks merging and no automatic fix round was started: automatic fix rounds are turned off (review.maxFixRounds is 0), or no open red problem is addressed to fix.",
  clean: (rounds: number): string =>
    rounds === 0 ? "The review found nothing that blocks merging." : `The review found nothing that blocks merging after ${rounds} automatic fix round${rounds === 1 ? "" : "s"}.`,
} as const;

/** Block reason when a fix step finds no session to resume. */
export const BLOCK_NO_IMPLEMENT_SESSION = "the fix step has no earlier implement or fix session to resume";

/** Why RunEngine.approveRun refused. */
export const APPROVE_ERROR_CODE = {
  notFound: "not-found",
  stopping: "stopping",
  notAwaitingHuman: "not-awaiting-human",
  openQuestion: "open-question",
} as const;
export type ApproveErrorCode = (typeof APPROVE_ERROR_CODE)[keyof typeof APPROVE_ERROR_CODE];

/** Event kind appended when an awaiting-human run is approved. */
export const RUN_APPROVED_EVENT = "run.approved";

/** Decision comment recording who approved a run. */
export const approveDecisionComment = (actor: string): string => `approved by ${actor}`;

/** Why a merge step refused to advance base. */
export const MERGE_REFUSAL = {
  conflict: "conflict",
  testsFailed: "tests-failed",
  mainNotOnBase: "main-not-on-base",
  /** The feature branch the merge would move is checked out in a worktree (the main checkout included). */
  targetCheckedOut: "target-checked-out",
  localChanges: "local-changes",
  /** The run worktree has staged or unstaged changes to tracked files that no commit holds. */
  uncommittedChanges: "uncommitted-changes",
  /** The merge step hit an error (git, copy or setup failure, base moving too long, a missing project); approving again retries. */
  mergeFailed: "merge-failed",
} as const;
export type MergeRefusalReason = (typeof MERGE_REFUSAL)[keyof typeof MERGE_REFUSAL];

/** Folder inside the run's evidence folder that holds the output of merge-time setup and tests. */
export const MERGE_EVIDENCE_DIR = "merge";
/** Log of one merge-time test attempt, named by its attempt number across the run's approvals. */
export const mergeTestLogName = (attempt: number): string => `attempt-${attempt}-tests.log`;
/** Log of one merge-time setup command of an attempt. */
export const mergeSetupLogName = (attempt: number, index: number): string =>
  `attempt-${attempt}-setup-${String(index + 1).padStart(2, "0")}.log`;
/** Matches the attempt number at the start of a merge-time log name. */
export const MERGE_LOG_ATTEMPT_PATTERN = /^attempt-(\d+)-/;

/** Commit message of the merge commit, and of the commit that holds the task file after the task is closed. */
export const mergeCommitMessage = (taskId: string, title: string | undefined): string =>
  title ? `Merge ${taskId}: ${title}` : `Merge ${taskId}`;
export const closeCommitMessage = (taskId: string): string => `Close ${taskId}`;

/** How many first-parent commits of base are searched for the merge commit of an already merged branch. */
export const MERGE_COMMIT_SEARCH_LIMIT = 500;

/** Details the merge step reports with a refusal. */
export const MERGE_DETAIL = {
  conflict: (files: readonly string[]): string => `merge conflict in: ${files.join(", ")}`,
  targetCheckedOut: (targetBranch: string, worktree: string | undefined): string =>
    `the feature branch ${targetBranch} is checked out in ${worktree ?? "a worktree"}; check out another branch there, then approve again`,
  mainNotOnBase: (currentBranch: string | null, baseBranch: string): string =>
    `the main checkout is on ${currentBranch ?? "a detached HEAD"}, not ${baseBranch}`,
  localChanges: "the main checkout could not be fast-forwarded",
  testsExited: (command: string, exitCode: number | null): string =>
    `merge-time tests \`${command}\` exited with code ${exitCode ?? "none"}`,
  testsTimedOut: (command: string, timeoutMs: number): string =>
    `merge-time tests \`${command}\` timed out after ${timeoutMs} ms`,
  setupFailed: (message: string): string => `merge-time setup failed: ${message}`,
  uncommittedChanges: (files: readonly string[]): string =>
    `the run worktree has uncommitted changes to tracked files, which a merge would drop: ${files.join(", ")}`,
} as const;

/** Comment on the task when the merge step refused. */
export const mergeRefusedComment = (runId: number, reason: string, detail: string, files: readonly string[] | undefined): string =>
  `executor: factory\nrun: ${runId}\nmerge refused: ${reason}\ndetail: ${detail}${files && files.length > 0 ? `\nfiles:\n${files.map((f) => `- ${f}`).join("\n")}` : ""}`;

/** Comment on the task when the run branch is merged. */
export const mergedComment = (runId: number, mergeSha: string, testsRan: boolean, targetBranch: string): string =>
  `executor: factory\nrun: ${runId}\nmerged: ${mergeSha}\nbranch: ${targetBranch}\nmerge-time tests: ${testsRan ? "passed" : "not run"}`;

/** Start of the title of a follow-up task made from a Check after merge line. */
export const FOLLOW_UP_TITLE_PREFIX = "Check after merge: ";
/** Longest check text kept in a follow-up task's title; the description has the full text. */
export const FOLLOW_UP_TITLE_CHECK_MAX = 80;
/** Text used in a follow-up's description when its line names no requirement. */
export const FOLLOW_UP_NO_REQUIREMENT = "(no requirement named)";

/** Title of the follow-up task for a Check after merge line. */
export const followUpTitle = (check: string): string => {
  const flat = check.replace(/\s+/g, " ").trim();
  return `${FOLLOW_UP_TITLE_PREFIX}${flat.length > FOLLOW_UP_TITLE_CHECK_MAX ? `${flat.slice(0, FOLLOW_UP_TITLE_CHECK_MAX - 1).trimEnd()}…` : flat}`;
};

/** Description of the follow-up task for a Check after merge line. */
export const followUpDescription = (line: { requirements: readonly string[]; check: string }, taskId: string, runId: number): string =>
  [
    line.check,
    "",
    `Requirement: ${line.requirements.length > 0 ? line.requirements.join(", ") : FOLLOW_UP_NO_REQUIREMENT}`,
    `Follow-up of ${taskId}, run ${runId}. This could not be checked before the merge.`,
  ].join("\n");

/** Run outcome text after a merge. */
export const mergedOutcome = (mergeSha: string, problems: readonly string[]): string =>
  problems.length === 0 ? `merged ${mergeSha}` : `merged ${mergeSha}; close-out incomplete: ${problems.join("; ")}`;

/** Folder under the run's prepare folder holding the logs of setup commands the sync step reran. */
export const SYNC_SETUP_DIR = "sync";
/** Folder under the run's prepare folder for the setup logs of the base-commit worktree. */
export const BASE_TESTS_SETUP_DIR = "base-tests";
/** Lines a merge conflict leaves at the start and end of a conflicted block. */
export const CONFLICT_MARKER_PATTERN = "^(<<<<<<<|>>>>>>>)( |$)";

/** Line added to the task notes of a step whose session factory ended after it had returned its structured output. */
export const ENDED_AFTER_OUTPUT_NOTE =
  "The session was ended by factory after it returned its output: no final result arrived within the grace period (a background command was probably still running), so the session and its background tasks were stopped.";

/** Log line for the same event. */
export const endedAfterOutputLog = (stepRole: string, runId: number): string =>
  `run ${runId}: ${stepRole} session ended by factory after it returned its output (no final result in the grace period)`;

/** First line of the task note a verify session adds when factory ended it after its output. */
export const VERIFY_SESSION_NOTE_HEADING = "Verify session:";

/** How many unmerged feature branch commits the task comment lists. */
export const FEATURE_UNMERGED_LIST_LIMIT = 20;

/** Comment lines about the feature branch after a parent's merge. */
export const featureBranchComment = (featureBranch: string, outcome: { status: string; unmerged?: readonly string[] }): string =>
  outcome.status === "kept"
    ? `feature branch ${featureBranch} kept: its tip is not in the merge; commits not merged:\n${(outcome.unmerged ?? []).map((l) => `- ${l}`).join("\n")}`
    : outcome.status === "missing"
      ? `feature branch ${featureBranch} was already gone`
      : `feature branch ${featureBranch} deleted`;
/** Error codes of RunEngine.resumeRun. */
export const RESUME_ERROR_CODE = {
  notFound: "not-found",
  notBlocked: "not-blocked",
  stopping: "stopping",
  /** The run's blocked step cannot be found or has no state to go back to. */
  notResumable: "not-resumable",
  invalidLimit: "invalid-limit",
} as const;
export type ResumeErrorCode = (typeof RESUME_ERROR_CODE)[keyof typeof RESUME_ERROR_CODE];

/** Event kind appended when a blocked run is resumed. */
export const RUN_RESUMED_EVENT = "run.resumed";

/** The run state a blocked run goes back to for each step role that can block it. */
export const RESUME_STATE_FOR_ROLE: Readonly<Record<string, string>> = {
  [STEP_ROLE.claim]: RUN_STATE.claimed,
  [STEP_ROLE.worktree]: RUN_STATE.worktree,
  [STEP_ROLE.prepare]: RUN_STATE.prepare,
  [STEP_ROLE.implement]: RUN_STATE.implement,
  [STEP_ROLE.fix]: RUN_STATE.fix,
  [STEP_ROLE.sync]: RUN_STATE.sync,
  [STEP_ROLE.verify]: RUN_STATE.verify,
  [STEP_ROLE.review]: RUN_STATE.review,
  [STEP_ROLE.evidence]: RUN_STATE.evidence,
};

/** Step roles that run an agent session, so a turn or time limit applies to them. */
export const AGENT_STEP_ROLES: readonly string[] = [STEP_ROLE.implement, STEP_ROLE.fix, STEP_ROLE.verify, STEP_ROLE.review];

/** Upper bounds for the limits a resume can give, so a typo cannot lift a limit to a runaway value. */
export const MAX_RESUME_TURNS = 10_000;
export const MAX_RESUME_MINUTES = 24 * 60;
export const MAX_RESUME_BUDGET_USD = 1_000;

/** What each session exit subtype that means a limit stopped the session is called in the resume note. */
export const LIMIT_EXIT_NAMES: Readonly<Record<string, string>> = {
  error_max_turns: "turn limit",
  factory_max_turns: "turn limit",
  factory_wall_clock: "time limit",
  error_max_budget_usd: "budget limit",
};

const RESUME_CHECK_TAIL =
  "Run `git status` to see your partial edits and carry on from where you stopped. The verification plan file (verification-plan.md in the evidence folder) may already exist: check with `test -e` first and do not overwrite it.";

/** Note added to the prompt of a step resumed after a limit stopped its session. */
export const limitResumeNote = (limitName: string): string =>
  `Your previous run of this step was stopped by the ${limitName} before you finished. The operator has resumed it. Finish your work and give the final summary. ${RESUME_CHECK_TAIL}`;

/** Note added to the prompt of a step resumed after it blocked for another reason. */
export const blockedResumeNote = (reason: string): string =>
  `Your previous run of this step stopped before you finished (${reason}). The operator has resumed it. Finish your work and give the final summary. ${RESUME_CHECK_TAIL}`;

/** Comment on the task saying a blocked run was resumed, and by whom. */
export const resumedComment = (runId: number, actor: string, step: string, limits: string): string =>
  `executor: factory\nrun: ${runId}\nresumed by: ${actor}\nfrom step: ${step}${limits ? `\nlimits: ${limits}` : ""}`;

/** Why RunEngine.sendBack refused. */
export const SEND_BACK_ERROR_CODE = {
  notFound: "not-found",
  emptyComment: "empty-comment",
  notSendable: "not-sendable",
  openQuestion: "open-question",
  stopping: "stopping",
} as const;
export type SendBackErrorCode = (typeof SEND_BACK_ERROR_CODE)[keyof typeof SEND_BACK_ERROR_CODE];

/** Event kinds appended when the human sends a run back: with the plan waiting (a plan revision) or with the review waiting (a fix round starts as well). */
export const RUN_SENT_BACK_EVENT = "run.sentBack";
export const RUN_PLAN_REVISION_EVENT = "run.planRevision";

/** Decision kind recorded for every send back, of a plan or of finished work. */
export const SEND_BACK_DECISION_KIND = "send_back";

/** Comment on the task saying the human sent a run's work back with a comment. */
export const sentBackComment = (runId: number, actor: string, round: number, comment: string): string =>
  `executor: factory\nrun: ${runId}\nsent back by: ${actor}\nfix round: ${round}\ncomment: ${comment}`;

/** Comment on the task saying the human sent a run's plan back with a comment. */
export const planSentBackComment = (runId: number, actor: string, version: number, comment: string): string =>
  `executor: factory\nrun: ${runId}\nplan: sent back by ${actor}; revising to version ${version}\ncomment: ${comment}`;

/** Decision comment of a send back: the human's own words. */
export const sendBackDecisionComment = (comment: string): string => comment;

/** Why RunEngine.resolveMergeConflicts refused. */
export const RESOLVE_CONFLICTS_ERROR_CODE = {
  notFound: "not-found",
  notConflicted: "not-conflicted",
  openQuestion: "open-question",
  busy: "busy",
  mergeFailed: "merge-failed",
  stopping: "stopping",
} as const;
export type ResolveConflictsErrorCode = (typeof RESOLVE_CONFLICTS_ERROR_CODE)[keyof typeof RESOLVE_CONFLICTS_ERROR_CODE];

/** Event kind appended when the operator asks to resolve the conflict a refused merge hit. */
export const RUN_CONFLICT_RESOLVE_EVENT = "run.conflictResolveRequested";

/** Label above the operator's comment in a conflict fix prompt. */
export const OPERATOR_CONFLICT_GUIDANCE_LABEL = "Operator's guidance on combining the two sides:";

/** Comment on the task saying the operator started a fix round for the conflict a merge refusal hit. */
export const conflictResolveComment = (runId: number, actor: string, round: number, files: readonly string[], comment?: string): string =>
  `executor: factory\nrun: ${runId}\nmerge conflict fix requested by: ${actor}\nfix round: ${round}\nfiles:\n${files.map((f) => `- ${f}`).join("\n")}${comment ? `\ncomment: ${comment}` : ""}`;

/** Comment on the task saying the operator asked to resolve a conflict but the merge was clean, so the run is verified again. */
export const conflictResolveCleanComment = (runId: number, actor: string, round: number, comment?: string): string =>
  `executor: factory\nrun: ${runId}\nmerge conflict fix requested by: ${actor}\nthe merge of the current base tip was clean; verifying again as round ${round}${comment ? `\ncomment: ${comment}` : ""}`;

/** Comment on the task saying a run with a live session was aborted and its session stopped. */
export const liveAbortedComment = (runId: number, actor: string, state: string): string =>
  `executor: factory\nrun: ${runId}\naborted by: ${actor}\nsession stopped in state: ${state}`;

/** How long RunEngine.abortRun waits for a run's work to end after firing its abort signal. */
export const ABORT_WAIT_MS = 30_000;

/** Run states a live abort or retry accepts besides blocked: runs in flight (not merging), queued runs and runs that wait for the human. */
export const LIVE_ABORT_RUN_STATES: readonly string[] = [
  ...RESUMABLE_RUN_STATES.filter((s) => s !== RUN_STATE.merging),
  RUN_STATE.queued,
  RUN_STATE.awaitingHuman,
];

/** Prompt text of a plan revision: the human's comment on the plan's latest version. */
export const planRevisionNote = (version: number, comment: string): string =>
  `The operator read version ${version} of your plan and sent it back with this comment:\n\n${comment}\n\nMake a new version of the plan that answers the comment, and return the full plan again, not only the changes.`;

/** Statement rows (run-statements.md): the author names, the statuses factory writes itself and the factory shoulds. */
export const STATEMENT_AUTHOR = { factory: "factory", verify: "verify", review: "review", fix: "fix", operator: "operator" } as const;
/** An author name for a step's model, such as `verify:claude-opus`. */
export const statementAuthor = (role: string, model: string | null): string => (model ? `${role}${STATEMENT_AUTHOR_SEPARATOR}${model}` : role);

export const STATEMENT_NEXT = { fix: "fix", verify: "verify", operator: "operator", later: "later" } as const;
/** Who a review says acts next on a problem: a statement `next` value, or `nobody` (stored as no `next`). */
export const NEXT_NOBODY = "nobody";
export const REVIEW_NEXT_VALUES = [STATEMENT_NEXT.fix, STATEMENT_NEXT.verify, STATEMENT_NEXT.operator, STATEMENT_NEXT.later, NEXT_NOBODY] as const;
export type ReviewNext = (typeof REVIEW_NEXT_VALUES)[number];
export const STATEMENT_KIND = { should: "should", verdict: "verdict", problem: "problem", choice: "choice", note: "note" } as const;
/** The status a verdict on a test rerun or the drive-guidance check carries. */
export const VERDICT_STATUS = { pass: "pass", fail: "fail", notMet: "not met", notReported: "not reported", qualifiedPass: "qualified pass", replaced: "replaced", withdrawn: "withdrawn", notYetJudged: "not yet judged" } as const;
/** What a verdict on a problem or choice says (run-statements.md, Threads). */
export const THREAD_STATUS = {
  confirmed: "confirmed",
  partlyAddressed: "partly addressed",
  notAddressed: "not addressed",
  approvedWhileOpen: "approved while open",
  /** The fix agent's claim that it dealt with a statement; it does not close the thread. */
  addressed: "addressed",
  /** The fix agent's refusal to act on a statement, with a reason. */
  declined: "declined",
  /** The author, or the operator, takes the statement back; final, unlike `confirmed`. */
  withdrawn: "withdrawn",
} as const;
export type ThreadStatus = (typeof THREAD_STATUS)[keyof typeof THREAD_STATUS];
/** The statuses a reviewer may give a listed problem or choice. */
export const REVIEW_THREAD_STATUSES = [THREAD_STATUS.confirmed, THREAD_STATUS.partlyAddressed, THREAD_STATUS.notAddressed, THREAD_STATUS.withdrawn] as const;
/** The statuses the fix agent may give a statement its round listed. */
export const FIX_THREAD_STATUSES = [THREAD_STATUS.addressed, THREAD_STATUS.declined] as const;
/** The statuses that close a thread; the latest verdict on it decides. */
export const CLOSING_THREAD_STATUSES: readonly string[] = [THREAD_STATUS.confirmed, THREAD_STATUS.approvedWhileOpen, THREAD_STATUS.withdrawn];
/** The most characters of one statement's body a prompt shows. */
export const THREAD_BODY_MAX_CHARS = 1500;
/** The title of the note that stores an operator's send-back comment, and the source it names in `data`. */
export const OPERATOR_SEND_BACK_TITLE = (round: number): string => `Operator send-back, round ${round}`;
export const OPERATOR_SEND_BACK_SOURCE = "send-back";
/** The title of the note that stores an operator's merge-conflict guidance, and the source it names in `data`. */
export const OPERATOR_RESOLVE_CONFLICTS_TITLE = (round: number): string => `Operator guidance on merge conflicts, round ${round}`;
export const OPERATOR_RESOLVE_CONFLICTS_SOURCE = "resolve-conflicts";
/** The title of the verdict Approve writes on a thread still open. */
export const APPROVED_OPEN_TITLE = "Approved with this still open";
/** The body of factory's confirmed verdict on a problem its checks no longer produce. */
export const NO_LONGER_PRODUCED_NOTE = "This round's checks no longer produce this problem.";
/** Why factory refuses a statement that names `replaces` or a withdrawal (run-statements.md, Changing a statement). */
export const REPLACE_REFUSED = {
  wrongKind: "only a should, problem or choice can replace statements, and only of its own kind",
  unknownRef: (ref: string): string => `${ref} is not a statement of this run`,
  unlistedRef: (ref: string): string => `${ref} was not listed for this step`,
  mixedKind: (ref: string): string => `${ref} is not of the same kind`,
  replyTarget: (ref: string): string => `${ref} is the statement this one answers, and a reply never replaces what it answers`,
  itself: "a statement cannot replace itself",
  shouldNotOperator: (ref: string): string => `${ref} is a should, which only the operator can replace`,
  otherRole: (ref: string): string => `${ref} was written by another role, so only its author or the operator can replace it`,
  withdrawNotAuthor: (ref: string): string => `${ref} was written by another role, so only its author or the operator can withdraw it`,
  withdrawShould: (ref: string): string => `${ref} is a should, which only the operator can withdraw`,
  withdrawNoTarget: "a withdrawal must reply to the statement it withdraws",
  withdrawKind: (ref: string): string => `${ref} is not a should, problem or choice, so it cannot be withdrawn`,
} as const;
/** The title of a verdict on a thread. */
export const replyTitle = (ref: string, status: string): string => `Reply to ${ref}: ${status}`;

/** Why factory's judge did not accept a claimed pass (stored on its verdict's `data`). */
export const PROOF_REJECTED = { noProof: "no proof", emptyLog: "empty log" } as const;
export type ProofRejected = (typeof PROOF_REJECTED)[keyof typeof PROOF_REJECTED];
/** The separator between a statement author's role and its model, as in `verify:claude-opus`. */
export const STATEMENT_AUTHOR_SEPARATOR = ":";
/** The role part of a statement author such as `verify:claude-opus`. */
export const statementRole = (author: string): string => author.split(STATEMENT_AUTHOR_SEPARATOR)[0]!;
/** The proof method written for a walkthrough frame, a test transcript and a rejected proof. */
export const PROOF_METHOD = { observed: "observed", test: "test", read: "read" } as const;

/** Keys of the shoulds factory writes for its own checks, with the sentence each states. */
export const FACTORY_SHOULD = {
  mergesCleanly: { key: "merges-cleanly", text: "The change merges cleanly with the target branch" },
  testsPass: { key: "tests-pass", text: "The test command passes" },
  driveGuidance: { key: "drive-guidance", text: "The repo documents how to drive the app" },
  standingRules: { key: "standing-rules", text: "The change follows the repo's standing rules (CLAUDE.md, AGENTS.md)" },
} as const;
