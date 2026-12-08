import { z } from "zod";
import type { TaskDetail } from "../backlog/schemas.js";
import { RESERVED_NAMES_DESCRIPTION, VERIFICATION_PLAN_FILE, VERIFY_DIFF_MAX_CHARS, notesSessionHeading } from "./constants.js";
import { featureMergeLines, type FeatureMergeContext } from "./feature-merge.js";
import { numberItems } from "./task-items.js";

/** Structured final output requested from the implement session. */
export const implementSummarySchema = z.object({
  changed: z.string().describe("What changed"),
  verified: z.string().describe("What was verified, and how"),
  left: z.string().describe("What is left to do, or an empty string when nothing"),
  verificationPlan: z
    .string()
    .describe("This run's final verification plan as markdown: the one saved before coding, with any later change marked as a change. Only this run's plan: do not repeat the task's existing plan. Use headings of level 3 or deeper inside it"),
  evidence: z
    .string()
    .describe("The files saved in the run's evidence folder, one per line, each with what it shows"),
});
export type ImplementSummary = z.infer<typeof implementSummarySchema>;

export const IMPLEMENT_COMMIT_INSTRUCTION =
  "Commit your work on the current branch at checkpoints (do not push, do not switch branches).";
export const IMPLEMENT_SUMMARY_INSTRUCTION =
  "Finish with a structured summary: `changed` (what changed), `verified` (what you verified and how), `left` (what is left), `verificationPlan` (the final version of your own run's verification plan: the plan you saved before coding, with any later change marked as a change, written as a plan and not as a report of results; do not restate the task's existing plan, and use headings of level 3 or deeper inside it) and `evidence` (the files you saved in the evidence folder, one per line, each with what it shows).";

/** File in the run's evidence folder that holds the plan as it was before coding. */

export const VERIFICATION_PLAN_INSTRUCTION = [
  "Before you write any code, write a verification plan. It covers:",
  "- how each acceptance criterion and each definition of done item will be shown;",
  "- the edge cases you expect (empty or invalid input, error paths, other entry points to the same feature);",
  "- nearby features to re-check for regressions, including ones the test suite does not cover;",
  "- the evidence each check should produce (test output, a log, a screenshot, a transcript).",
  `Write it in the future tense, as a plan with no results in it. Save it as ${VERIFICATION_PLAN_FILE} in the evidence folder (named below) before you edit any file in the worktree. Do not rewrite or edit that saved file afterwards: it is the record of what you planned before the code existed. If the work changes the plan, say what changed and why in the \`verificationPlan\` field of your final summary, which is the final version of the plan.`,
].join("\n");

export const VERIFICATION_PLAN_DECISION_INSTRUCTION =
  "If the plan involves a material product, architecture or workflow decision, call the `ask_operator` tool before you start coding and end your turn. Put the draft plan, or the part of it the decision affects, in the question text together with the decision and your recommended option: the operator sees only the question, and no plan is recorded for a step that asks.";

/** Heading of the task's existing plan in the implement prompt. */
export const EXISTING_PLAN_HEADING = "## Existing implementation plan";
export const EXISTING_PLAN_INSTRUCTION =
  "The task already has an implementation plan (above). Build your verification plan on it: keep what it asks for and add what it misses. Return only your own run's plan in `verificationPlan` and do not restate the existing plan: factory keeps the existing text and records your plan after it, under a heading for this run.";

/** Tells the agent where to save the output of the checks it runs. */
export function evidenceInstruction(evidenceDir: string): string {
  return [
    `Save the output of the checks you run (tests, lint, type check, and anything else the plan calls for) as files in the evidence folder: ${evidenceDir}`,
    "Write them from the shell, for example `<command> 2>&1 | tee <evidence folder>/<name>.log`; the file edit tools are limited to the worktree. Name each file for what it shows. A claim that a check passed is not accepted without its saved output.",
  ].join("\n");
}

/** Tells the agent not to leave background commands running, since they hold its session open after it has finished. */
export const NO_BACKGROUND_INSTRUCTION =
  "Do not leave commands running in the background when you finish: stop every background command, server or watcher you started (check with `jobs` and `ps`) before you return your final answer.";

/** Keeps live app demonstrations in the verify step, which repeats them, so the implement step stays within its turn limit. */
export const LEAVE_LIVE_DEMO_INSTRUCTION =
  "Run the project's checks (tests, lint, type check) and save their output as evidence. Leave live demonstrations of the app (for example a scratch factoryd through the verify-factory skill) to the verify step, unless an acceptance criterion can only be checked that way while you are coding.";

/** Keeps broad searches out of the main session, whose turns are limited. */
export const USE_SUBAGENTS_INSTRUCTION =
  "Delegate broad code searches and other self-contained side work to subagents, and keep the main session for planning, editing and committing.";

export const ASK_OPERATOR_INSTRUCTION =
  "When you hit a material decision, an unexpected scope change or a missing precondition, call the `ask_operator` tool and end your turn instead of guessing, narrowing the task or substituting an easier one.";

/** Implement prompt: title, description, acceptance criteria, definition of done, references and instructions. */
export function buildImplementPrompt(task: TaskDetail, evidenceDir: string, resumeNote?: string): string {
  const lines = [`Implement ${task.id}: ${task.title}`, ""];
  if (task.description) lines.push("## Description", task.description, "");
  const criteria = numberItems("ac", task.acceptanceCriteria);
  if (criteria.length) lines.push("## Acceptance criteria", ...criteria.map((c) => `${c.number}. ${c.text}`), "");
  const dod = numberItems("dod", task.definitionOfDone);
  if (dod.length) lines.push("## Definition of done", ...dod.map((c) => `${c.number}. ${c.text}`), "");
  const existingPlan = task.implementationPlan?.trim();
  if (existingPlan) lines.push(EXISTING_PLAN_HEADING, existingPlan, "", EXISTING_PLAN_INSTRUCTION, "");
  const references = (task.references ?? []).filter((r) => r.length > 0);
  if (references.length) lines.push("## References", ...references.map((r) => `- ${r}`), "");
  lines.push(
    "Factory owns task status and notes: do not edit task files or run `backlog` commands.",
    IMPLEMENT_COMMIT_INSTRUCTION,
    ASK_OPERATOR_INSTRUCTION,
    NO_BACKGROUND_INSTRUCTION,
    LEAVE_LIVE_DEMO_INSTRUCTION,
    USE_SUBAGENTS_INSTRUCTION,
    "",
    VERIFICATION_PLAN_INSTRUCTION,
    VERIFICATION_PLAN_DECISION_INSTRUCTION,
    "",
    evidenceInstruction(evidenceDir),
    "",
    IMPLEMENT_SUMMARY_INSTRUCTION,
  );
  if (resumeNote) lines.push("", resumeNote);
  return lines.join("\n");
}

/** Notes block for a finished implement session with a valid structured summary. */
export function formatSummaryNotes(sessionId: string, summary: ImplementSummary, planFileLine?: string): string {
  return [
    notesSessionHeading(sessionId),
    `Changed: ${summary.changed}`,
    `Verified: ${summary.verified}`,
    `Left: ${summary.left}`,
    `Evidence: ${summary.evidence.trim() || "(none saved)"}`,
    ...(planFileLine ? [planFileLine] : []),
  ].join("\n");
}

/** Notes block when the structured summary is missing or invalid. */
export function formatMissingSummaryNotes(
  sessionId: string,
  failure: string | undefined,
  resultText: string | null,
  planFileLine?: string,
): string {
  return [
    notesSessionHeading(sessionId),
    `Structured summary was missing${failure ? ` (${failure})` : ""}.`,
    `Result: ${resultText && resultText.trim() ? resultText.trim() : "(no result text)"}`,
    ...(planFileLine ? [planFileLine] : []),
  ].join("\n");
}

/** Where the repo keeps skills that tell an agent how to verify its app. */
export const VERIFICATION_SKILL_DIR = ".claude/skills";

export const VERIFY_JOBS_INSTRUCTION = [
  "You are the verify step. You have three jobs:",
  "1. Prove the task's requirements were met: each acceptance criterion and each definition of done item, worked through from the verification plan.",
  "2. Prove nothing else broke, and that the working agreements in the repo's CLAUDE.md and AGENTS.md were followed. If the repo has neither file, say so in your write-up and do not report a working-agreement check: there is nothing to check against.",
  "3. Package that proof as evidence for the operator, who will compare it with what they meant.",
  "Every result you report must cite an artifact you captured in the evidence folder (a screenshot, a recording, a transcript, test output). A result without an artifact counts as fail.",
].join("\n");

export const VERIFY_GUIDANCE_INSTRUCTION = `Work out how to exercise the app from the repo's own guidance: a verification skill under ${VERIFICATION_SKILL_DIR}, CLAUDE.md and AGENTS.md. Factory does not prescribe how. If the repo has no such guidance, do your best from the code, say so in your write-up, and suggest adding a verification skill.`;

/** Tells the verify agent where it may write. */
export function verifyWriteInstruction(evidenceDir: string): string {
  return [
    `The evidence folder is: ${evidenceDir}`,
    `The file edit tools may write only there, and the worktree must not change: do not edit, create or delete files in it, and do not commit. In the evidence folder, do not change a file the implementer saved (such as ${VERIFICATION_PLAN_FILE}); add new files instead.`,
    "Save captured output from the shell into the evidence folder, for example `<command> 2>&1 | tee <evidence folder>/<name>.log`. Factory compares the worktree before and after your session and blocks the run if anything differs. Do not edit task files or run `backlog` commands.",
    `${RESERVED_NAMES_DESCRIPTION}.`,
  ].join("\n");
}

/** Tells the verify agent to rerun the project's test command and report it. */
export function verifyTestInstruction(testCommand: string): string {
  return [
    `Rerun the project's test command as a backstop and report it in \`testRun\`: \`${testCommand}\``,
    "Save its full output in the evidence folder (for example with `tee`) and set `testRun.transcript` to that file's path relative to the evidence folder, `testRun.exitCode` to the command's exit code and `testRun.command` to what you ran. Factory blocks the run when the exit code is not 0, the file is missing, or `testRun` is absent.",
  ].join("\n");
}

export interface VerifyPromptInput {
  task: TaskDetail;
  evidenceDir: string;
  /** The run's base commit, in full. */
  baseSha: string;
  /** Output of `git diff` against the base commit. */
  diff: string;
  /** URL of the dev server factory started, or of the app when it needs no start. */
  appUrl?: string;
  /** Whether factory started the app's dev server itself. */
  devServerStarted?: boolean;
  testCommand?: string;
  /** Project config `verify.app.instructions`. */
  appInstructions?: string;
  /** Added when an earlier attempt of the step was interrupted. */
  resumeNote?: string;
  /** Set for a feature merge run: the subtasks the combined diff came from. */
  featureMerge?: FeatureMergeContext;
}

/** The diff as the prompt carries it: at most VERIFY_DIFF_MAX_CHARS, with a note when it was cut. */
export function capDiff(diff: string, baseSha: string): string {
  if (diff.length <= VERIFY_DIFF_MAX_CHARS) return diff;
  return `${diff.slice(0, VERIFY_DIFF_MAX_CHARS)}\n\n[diff truncated at ${VERIFY_DIFF_MAX_CHARS} of ${diff.length} characters: run \`git diff ${baseSha}\` for the rest]`;
}

/** Note for a resumed verify session whose dev server was restarted on a new port. */
export const devServerRestartedNote = (url: string): string =>
  `Factory restarted the dev server and it is now at ${url}; the port changed, so use this URL instead of the earlier one.`;

/**
 * Verify prompt: the task as the implementer saw it (numbered items match the numbers factory stores),
 * the run's verification plan, the diff, how to reach the app, the test command, the write limits and
 * the report to return.
 */
export function buildVerifyPrompt(input: VerifyPromptInput): string {
  const { task } = input;
  const lines = [`Verify ${task.id}: ${task.title}`, "", VERIFY_JOBS_INSTRUCTION, ""];
  if (task.description) lines.push("## Description", task.description, "");
  const criteria = numberItems("ac", task.acceptanceCriteria);
  if (criteria.length) lines.push("## Acceptance criteria", ...criteria.map((c) => `${c.number}. ${c.text}`), "");
  const dod = numberItems("dod", task.definitionOfDone);
  if (dod.length) lines.push("## Definition of done", ...dod.map((c) => `${c.number}. ${c.text}`), "");
  const plan = task.implementationPlan?.trim();
  lines.push(
    "## Verification plan",
    `The implementer saved its plan from before coding as ${VERIFICATION_PLAN_FILE} in the evidence folder.${plan ? " The task's implementation plan field, which holds this run's plan, follows." : ""}`,
    ...(plan ? ["", plan] : []),
    "",
  );
  if (input.featureMerge) lines.push("## Feature merge", ...featureMergeLines(task.id, input.featureMerge), "There is no implementer verification plan for this run: work out the checks from the criteria and the combined diff.", "");
  lines.push(`## Diff against the base commit ${input.baseSha}`, input.diff.trim() ? capDiff(input.diff, input.baseSha) : "(no changes)", "");
  if (input.appUrl) {
    lines.push(
      "## App",
      input.devServerStarted
        ? `Factory started the app's dev server. It answers at ${input.appUrl}; factory stops it when your session ends.`
        : `The app is reachable at ${input.appUrl}.`,
      "",
    );
  }
  if (input.appInstructions) lines.push("## Project instructions for exercising the app", input.appInstructions, "");
  lines.push(VERIFY_GUIDANCE_INSTRUCTION, "");
  if (input.testCommand) lines.push(verifyTestInstruction(input.testCommand), "");
  lines.push(
    verifyWriteInstruction(input.evidenceDir),
    "",
    ASK_OPERATOR_INSTRUCTION,
    NO_BACKGROUND_INSTRUCTION,
    "",
    `Finish with the structured report: \`writeUp\` (markdown for the operator, including how you exercised the app and anything the repo's guidance lacks), \`criteria\` (one entry per acceptance criterion and definition of done item, numbered as above, each with a result, the artifacts that show it and a note), \`checks\` (the regression and working-agreement checks you ran, each with a result and artifacts)${input.testCommand ? " and `testRun`" : ""}.`,
  );
  if (input.resumeNote) lines.push("", input.resumeNote);
  return lines.join("\n");
}
