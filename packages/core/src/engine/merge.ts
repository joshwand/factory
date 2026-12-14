import { mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import type { MergeCheckResult } from "../git/worktrees.js";
import { buildChildEnv } from "../runner/env.js";
import type { EvidenceResult, Statement } from "../store/index.js";
import {
  MERGE_DETAIL,
  MERGE_EVIDENCE_DIR,
  STATEMENT_KIND,
  VERDICT_STATUS,
  MERGE_LOG_ATTEMPT_PATTERN,
  mergeSetupLogName,
  mergeTestLogName,
  type MergeRefusalReason,
} from "./constants.js";
import { BlockRun, CommandAborted, evidenceOutputDir, prepareWorktree, runSetupCommand } from "./prepare.js";
import { effectiveStatuses } from "./effective-status.js";
import { taskItems } from "./task-items.js";
import type { TaskDetail } from "../backlog/index.js";

/** What the merge step saves on its step row; `testLog` is relative to the run's evidence folder. */
export type MergeStepOutput =
  | {
      status: "merged";
      mergeSha: string;
      /** The branch the code went to; absent in outputs saved before runs had a target. */
      targetBranch?: string;
      closeSha: string | null;
      testsRan: boolean;
      testLog?: string;
      /** What went wrong closing the task after the merge; absent when the close-out was complete. */
      closeOutProblems?: string[];
    }
  | { status: "refused"; reason: MergeRefusalReason; detail: string; files?: string[]; testLog?: string };

/** The refused variant of MergeStepOutput. */
export type MergeRefusal = Extract<MergeStepOutput, { status: "refused" }>;

/** The folder inside the run's evidence folder that holds merge-time logs. */
export const mergeEvidenceDir = (factoryHome: string, runId: number): string =>
  path.join(evidenceOutputDir(factoryHome, runId), MERGE_EVIDENCE_DIR);

/** The next attempt number: one more than the highest attempt that already has a log in the folder. */
async function nextAttempt(dir: string): Promise<number> {
  let highest = 0;
  for (const name of await readdir(dir).catch(() => [] as string[])) {
    const match = MERGE_LOG_ATTEMPT_PATTERN.exec(name);
    if (match) highest = Math.max(highest, Number(match[1]));
  }
  return highest + 1;
}

export interface MergeTestsOptions {
  mainCheckout: string;
  worktreePath: string;
  factoryHome: string;
  runId: number;
  copyFiles: readonly string[];
  setup: readonly string[];
  envAllow: readonly string[];
  env?: NodeJS.ProcessEnv;
  /** The project's verify.tests command; none means there is nothing to run. */
  tests: string | undefined;
  /** Bound for each setup command and for the tests. */
  timeoutMs: number;
  /** Kills the running command's process group and makes runMergeTests throw CommandAborted. */
  signal?: AbortSignal;
}

export interface MergeTestsOutcome {
  /** False when verify.tests is not set, so nothing ran. */
  ran: boolean;
  check: MergeCheckResult;
  /** Log of the failing setup command or of the tests, relative to the run's evidence folder. */
  log?: string;
}

/**
 * Copies the configured files, runs the setup commands and then verify.tests in the merge worktree.
 * Output goes to the run's evidence folder under `merge/`, one set of logs per attempt. Throws
 * CommandAborted when the signal fires.
 */
export async function runMergeTests(options: MergeTestsOptions): Promise<MergeTestsOutcome> {
  if (options.tests === undefined) return { ran: false, check: { passed: true } };
  const dir = mergeEvidenceDir(options.factoryHome, options.runId);
  await mkdir(dir, { recursive: true });
  const attempt = await nextAttempt(dir);
  const relative = (name: string): string => path.join(MERGE_EVIDENCE_DIR, name);
  const failedSetupLog = async (): Promise<string | undefined> => {
    const prefix = `attempt-${attempt}-setup-`;
    return (await readdir(dir)).filter((n) => n.startsWith(prefix)).sort().at(-1);
  };
  try {
    await prepareWorktree({
      mainCheckout: options.mainCheckout,
      worktreePath: options.worktreePath,
      factoryHome: options.factoryHome,
      runId: options.runId,
      copyFiles: options.copyFiles,
      setup: options.setup,
      envAllow: options.envAllow,
      env: options.env,
      commandTimeoutMs: options.timeoutMs,
      ...(options.signal ? { signal: options.signal } : {}),
      outputDir: dir,
      logName: (index) => mergeSetupLogName(attempt, index),
    });
  } catch (err) {
    if (!(err instanceof BlockRun)) throw err;
    const log = await failedSetupLog();
    return {
      ran: false,
      check: { passed: false, detail: MERGE_DETAIL.setupFailed(err.message) },
      ...(log ? { log: relative(log) } : {}),
    };
  }
  const logName = mergeTestLogName(attempt);
  const result = await runSetupCommand(
    options.tests,
    options.worktreePath,
    buildChildEnv(options.env ?? process.env, options.envAllow),
    path.join(dir, logName),
    options.timeoutMs,
    options.signal,
  );
  if (result.aborted) throw new CommandAborted();
  if (result.timedOut) {
    return { ran: true, check: { passed: false, detail: MERGE_DETAIL.testsTimedOut(options.tests, options.timeoutMs) }, log: relative(logName) };
  }
  if (result.exitCode !== 0) {
    return { ran: true, check: { passed: false, detail: MERGE_DETAIL.testsExited(options.tests, result.exitCode) }, log: relative(logName) };
  }
  return { ran: true, check: { passed: true }, log: relative(logName) };
}

/** What the final summary reports about the run's implement or fix work. */
export interface WorkSummary {
  round: number;
  changed: string;
  verified: string;
  left: string;
}

export interface FinalSummaryInput {
  runId: number;
  branch: string;
  mergeSha: string;
  /** The branch the merge commit went to. */
  targetBranch: string;
  /** One entry per finished implement or fix step, oldest first. */
  work: readonly WorkSummary[];
  review: { blocking: boolean; summary: string } | undefined;
  tests: { ran: boolean; command: string | undefined; log: string | undefined };
  /** The parent's subtasks, for a feature merge run. */
  subtasks?: readonly { id: string; title: string }[];
  featureBranch?: string;
  /** What became of the feature branch: deleted, missing or kept. */
  featureStatus?: string;
}

/** The task's final summary, assembled from what the run stored; no model writes it. */
export function buildFinalSummary(input: FinalSummaryInput): string {
  const lines = [`Merged by factory run ${input.runId} (branch ${input.branch}) into ${input.targetBranch} as commit ${input.mergeSha}.`];
  if (input.subtasks) {
    lines.push("", "Subtasks:", ...input.subtasks.map((t) => `- ${t.id}: ${t.title}`));
  }
  if (input.featureBranch && input.featureStatus) lines.push("", `Feature branch ${input.featureBranch}: ${input.featureStatus}.`);
  for (const work of input.work) {
    lines.push("");
    if (input.work.length > 1) lines.push(`Round ${work.round}:`);
    lines.push(`Changed: ${work.changed}`, `Verified: ${work.verified}`);
    if (work.left.trim()) lines.push(`Left: ${work.left}`);
  }
  if (input.review) {
    lines.push("", `Review: ${input.review.blocking ? "blocked merging" : "nothing blocked merging"}. ${input.review.summary}`);
  }
  if (input.tests.ran) {
    lines.push("", `Merge-time tests passed${input.tests.command ? ` (\`${input.tests.command}\`)` : ""}${input.tests.log ? `; log: ${input.tests.log} in the run's evidence folder` : ""}.`);
  }
  return lines.join("\n");
}

/** The numbers of the criteria and DoD items whose stored evidence result is a pass and that the task still has with the same text. */
export function passedItemNumbers(
  results: readonly EvidenceResult[],
  task: Pick<TaskDetail, "acceptanceCriteria" | "definitionOfDone">,
): { ac: number[]; dod: number[] } {
  const current = taskItems(task);
  const pick = (kind: "ac" | "dod"): number[] =>
    results
      .filter(
        (r) =>
          r.kind === kind &&
          r.result === "pass" &&
          r.number !== null &&
          current.some((item) => item.kind === kind && item.number === r.number && item.text === r.text),
      )
      .map((r) => r.number!);
  return { ac: pick("ac"), dod: pick("dod") };
}

/**
 * The numbers of the criteria and DoD items to tick, read from the run's statements: an item is ticked when
 * its should's effective status in `round` is exactly a pass (a qualified pass is met but never ticked) and
 * the task still has an item with that kind and number and the same text as the should.
 */
export function passedItemNumbersFromStatements(
  statements: readonly Statement[],
  task: Pick<TaskDetail, "acceptanceCriteria" | "definitionOfDone">,
  round: number,
): { ac: number[]; dod: number[] } {
  const current = taskItems(task);
  const shoulds = new Map(statements.filter((s) => s.kind === STATEMENT_KIND.should).map((s) => [s.ref, s]));
  const passed = effectiveStatuses(statements, round).filter((e) => e.status === VERDICT_STATUS.pass);
  const pick = (kind: "ac" | "dod"): number[] =>
    passed.flatMap((e) => {
      const should = shoulds.get(e.should)!;
      const data = should.data as { source?: string; number?: number } | null;
      if (data?.source !== kind || data.number === undefined) return [];
      return current.some((item) => item.kind === kind && item.number === data.number && item.text === should.title) ? [data.number] : [];
    });
  return { ac: pick("ac"), dod: pick("dod") };
}
