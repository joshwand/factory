/** Run states the engine moves a run through. */
export const RUN_STATE = {
  queued: "queued",
  claimed: "claimed",
  worktree: "worktree",
  prepare: "prepare",
  implement: "implement",
  awaitingHuman: "awaiting-human",
  blocked: "blocked",
} as const;

/** Run states the engine resumes after a restart (the run was mid-flight). */
export const RESUMABLE_RUN_STATES: readonly string[] = [
  RUN_STATE.claimed,
  RUN_STATE.worktree,
  RUN_STATE.prepare,
  RUN_STATE.implement,
];

/** Step states. A step left `running` or `interrupted` in the store is an interrupted step. */
export const STEP_STATE = {
  running: "running",
  done: "done",
  failed: "failed",
  interrupted: "interrupted",
} as const;

/** Step roles recorded in the steps table. */
export const STEP_ROLE = {
  claim: "claim",
  worktree: "worktree",
  prepare: "prepare",
  implement: "implement",
} as const;

/** Event kinds the engine appends. */
export const ENGINE_EVENT = {
  stateChanged: "run.stateChanged",
  blocked: "run.blocked",
  backlogReverted: "run.backlogReverted",
  prepareFinished: "run.prepareFinished",
} as const;

/** Author recorded on comments factory adds to tasks. */
export const COMMENT_AUTHOR = "factory";

/** An implement step is attempted at most this many times (first run plus reruns) before the run is blocked. */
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

export const blockedComment = (runId: number, step: string, reason: string): string =>
  `executor: factory\nrun: ${runId}\nblocked: ${step}\nreason: ${reason}`;

export const INTERRUPTED_NOTE =
  "The previous turn of this step was interrupted. Run `git status` to check for partial edits before continuing.";

/** Per-run output layout under the factory home: `<home>/runs/<run id>/prepare/<NN>-setup.log`. */
export const RUNS_DIR = "runs";
export const PREPARE_DIR = "prepare";
export const prepareLogName = (index: number): string => `${String(index + 1).padStart(2, "0")}-setup.log`;

/** A single worktree.setup command is killed and the run blocked after this long. */
export const SETUP_COMMAND_TIMEOUT_MS = 15 * 60_000;

/** Grace between the timeout kill of a setup command and giving up on its output streams. */
export const SETUP_KILL_GRACE_MS = 2_000;

/** Heading of the notes block and the summary fields appended after a finished implement step. */
export const notesSessionHeading = (sessionId: string): string => `Session ${sessionId}:`;
export const UNKNOWN_SESSION_ID = "unknown";

export const backlogRevertedComment = (runId: number, paths: readonly string[]): string =>
  `executor: factory\nrun: ${runId}\nreverted: changes the agent made under the backlog folder\npaths:\n${paths.map((p) => `- ${p}`).join("\n")}`;
