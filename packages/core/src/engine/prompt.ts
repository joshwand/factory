import { z } from "zod";
import type { TaskDetail } from "../backlog/schemas.js";
import { RESERVED_NAMES_DESCRIPTION, SAVE_CHECK_TOOL, VERIFICATION_SKILL_DIR, VERIFY_DIFF_MAX_CHARS, notesSessionHeading } from "./constants.js";
import { featureMergeLines, type FeatureMergeContext } from "./feature-merge.js";
import { numberItems } from "./task-items.js";
import { threadsBlock, type ThreadsContext } from "./threads.js";

/** Structured final output requested from the implement session. */
export const implementSummarySchema = z.object({
  changed: z.string().describe("What changed"),
  verified: z.string().describe("What was verified, and how"),
  left: z.string().describe("What is left to do, or an empty string when nothing"),
  evidence: z
    .string()
    .describe("The files saved in the run's evidence folder, one per line, each with what it shows"),
});
export type ImplementSummary = z.infer<typeof implementSummarySchema>;

export const IMPLEMENT_COMMIT_INSTRUCTION =
  "Commit your work on the current branch at checkpoints (do not push, do not switch branches).";
export const IMPLEMENT_SUMMARY_INSTRUCTION =
  "Finish with a structured summary: `changed` (what changed), `verified` (what you verified and how), `left` (what is left) and `evidence` (the files you saved in the evidence folder, one per line, each with what it shows).";

/** Heading of the approved plan block in the implement prompt. */
export const APPROVED_PLAN_HEADING = "## Approved plan";
export const APPROVED_CONTEXT_HEADING = "### Read these first";
export const APPROVED_CONTEXT_INSTRUCTION =
  "Before anything else, read each of these files and folders (paths are relative to the worktree root). The operator approved the plan below on the assumption that you have read them.";
export const APPROVED_IMPLEMENTATION_HEADING = "### Implementation plan";
export const APPROVED_VERIFICATION_HEADING = "### Verification plan";
export const MISSING_CONTEXT_MARK = "(missing from the worktree)";
export const APPROVED_PLAN_DEPARTURE_INSTRUCTION =
  "Follow the approved plan. If the work needs to depart from it materially (a different design, a changed scope, a skipped acceptance criterion or a decision the plan did not make), call the `ask_operator` tool before you go ahead and end your turn. Put the departure, the reason and your recommended option in the question text: the operator sees only the question.";
/** Verify and review prompt text for a run with no approved plan. */
export const NO_VERIFICATION_PLAN_NOTE = "No approved verification plan is stored for this run. Work out the checks from the task and the diff.";
export const NO_APPROVED_PLAN_NOTE = "No approved plan is stored for this run: work from the task alone and call the `ask_operator` tool when a decision is unclear.";

/** The approved plan as the implement prompt carries it. */
export interface ApprovedPlan {
  implementationPlan: string;
  verificationPlan: string;
  context: ReadonlyArray<{ path: string; why: string }>;
  contextEmptyReason?: string;
  /** Context paths that are not in the worktree, checked just before the session starts. */
  missingContext: readonly string[];
}

/** The approved plan block: the context list first, as files to read, then the implementation plan and the verification plan. */
export function approvedPlanLines(plan: ApprovedPlan): string[] {
  const missing = new Set(plan.missingContext);
  const context =
    plan.context.length > 0
      ? plan.context.map((c) => `- ${c.path}${missing.has(c.path) ? ` ${MISSING_CONTEXT_MARK}` : ""}: ${c.why}`)
      : [`No files to read first: ${plan.contextEmptyReason?.trim() || "the plan names none"}`];
  return [
    APPROVED_PLAN_HEADING,
    "",
    APPROVED_CONTEXT_HEADING,
    APPROVED_CONTEXT_INSTRUCTION,
    ...context,
    "",
    APPROVED_IMPLEMENTATION_HEADING,
    plan.implementationPlan.trim(),
    "",
    APPROVED_VERIFICATION_HEADING,
    plan.verificationPlan.trim(),
    "",
    APPROVED_PLAN_DEPARTURE_INSTRUCTION,
    "",
  ];
}

/** Tells the agent where to save the output of the checks it runs. */
export function evidenceInstruction(evidenceDir: string): string {
  return [
    `Save the output of the checks you run (tests, lint, type check, and anything else the plan calls for) as files in the evidence folder: ${evidenceDir}`,
    `Run each check through the factory \`${SAVE_CHECK_TOOL}\` tool (the command and a log name): factory saves the log with the command first and its exit code last, so an empty typecheck log still shows that it ran. Logs written some other way, for example with \`tee\`, carry no exit code and an empty one is reported as not run. The file edit tools are limited to the worktree. Name each file for what it shows. A claim that a check passed is not accepted without its saved output.`,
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
export function buildImplementPrompt(task: TaskDetail, evidenceDir: string, plan?: ApprovedPlan, resumeNote?: string): string {
  const lines = [`Implement ${task.id}: ${task.title}`, "", ...(plan ? approvedPlanLines(plan) : [NO_APPROVED_PLAN_NOTE, ""])];
  if (task.description) lines.push("## Description", task.description, "");
  const criteria = numberItems("ac", task.acceptanceCriteria);
  if (criteria.length) lines.push("## Acceptance criteria", ...criteria.map((c) => `${c.number}. ${c.text}`), "");
  const dod = numberItems("dod", task.definitionOfDone);
  if (dod.length) lines.push("## Definition of done", ...dod.map((c) => `${c.number}. ${c.text}`), "");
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
    evidenceInstruction(evidenceDir),
    "",
    IMPLEMENT_SUMMARY_INSTRUCTION,
  );
  if (resumeNote) lines.push("", resumeNote);
  return lines.join("\n");
}

/** Notes block for a finished implement session with a valid structured summary. */
export function formatSummaryNotes(sessionId: string, summary: ImplementSummary): string {
  return [
    notesSessionHeading(sessionId),
    `Changed: ${summary.changed}`,
    `Verified: ${summary.verified}`,
    `Left: ${summary.left}`,
    `Evidence: ${summary.evidence.trim() || "(none saved)"}`,
  ].join("\n");
}

/** Notes block when the structured summary is missing or invalid. */
export function formatMissingSummaryNotes(
  sessionId: string,
  failure: string | undefined,
  resultText: string | null,
): string {
  return [
    notesSessionHeading(sessionId),
    `Structured summary was missing${failure ? ` (${failure})` : ""}.`,
    `Result: ${resultText && resultText.trim() ? resultText.trim() : "(no result text)"}`,
  ].join("\n");
}

export const VERIFY_JOBS_INSTRUCTION = [
  "You are the verify step. You have three jobs:",
  "1. Prove the task's requirements were met: each acceptance criterion and each definition of done item, worked through from the verification plan.",
  "2. Prove nothing else broke, and that the working agreements in the repo's CLAUDE.md and AGENTS.md were followed. If the repo has neither file, say so in your write-up and do not report a working-agreement check: there is nothing to check against.",
  "3. Package that proof as evidence for the operator, who will compare it with what they meant.",
  "Every result you report as a pass must cite an artifact you captured in the evidence folder (a screenshot, a recording, a transcript, test output) or, for a requirement about docs, config or code structure, a diff hunk (file and line range at the run's commit) that factory can find in the diff. A pass with neither counts as fail.",
].join("\n");

export const VERIFY_GUIDANCE_INSTRUCTION = `Work out how to exercise the app from the repo's own guidance: a verification skill under ${VERIFICATION_SKILL_DIR}, CLAUDE.md and AGENTS.md. Factory does not prescribe how. If that guidance does not tell you how to drive the real app, set \`driveGuidance.found\` to false and say what is missing in \`driveGuidance.source\`: factory then blocks the run so the repo can add it.`;

/** Tells the verify agent how to report each requirement, the walkthrough and its decisions. */
/** The walkthrough part of the report instruction for a run whose plan has no listed steps. */
export const WALKTHROUGH_INSTRUCTION =
  "In `walkthrough`, give one section per scenario of the approved verification plan, with one entry per step: a captured frame (screenshot, recording, terminal session or log excerpt from the real app) and a caption, or `notObserved` saying what the frame needed to show. Do not leave a step out.";

/** Heading of the plan steps with their ids in the verify prompt. */
export const VERIFY_STEPS_HEADING = "## Plan steps to answer";

/** The report instruction for the plan steps listed with ids: one `stepVerdicts` entry per id, and no `walkthrough`. */
export const STEP_VERDICTS_INSTRUCTION =
  "In `stepVerdicts`, give exactly one entry for each plan step id listed above: `should` (the id), then a captured frame (screenshot, recording, terminal session or log excerpt from the real app) and a caption, or `notObserved` saying what the frame needed to show. Do not leave a step out, and leave `walkthrough` empty.";

/** The plan steps as prompt lines, grouped by scenario in plan order, each with its id. */
export function stepShouldLines(steps: NonNullable<VerifyPromptInput["stepShoulds"]>): string[] {
  const lines: string[] = [VERIFY_STEPS_HEADING];
  let current: string | undefined;
  for (const st of steps) {
    if (st.scenario !== current) {
      current = st.scenario;
      lines.push(`### ${st.scenario}`, st.spec);
    }
    lines.push(`- ${st.ref}: step ${st.step}: ${st.text}`);
  }
  lines.push("");
  return lines;
}

export const VERIFY_REPORT_INSTRUCTION = [
  "For each requirement report a status (pass, fail, not met, not reported, not applicable, flaky, reason wrong, or qualified pass with its qualifier), the method that showed it (observed in the real app, test, read, or none), a proof excerpt quoted in the report (the test name and assertion, the diff lines, the log lines; \"71 passed\" alone shows only that tests ran) and a note.",
  WALKTHROUGH_INSTRUCTION,
  "In `decisions`, list the choices visible in the diff that the reviewer may overrule: readings of an ambiguous requirement, scope calls, user-visible formats and changes the task did not ask for. Leave out plain bugs and unchanged behavior.",
].join("\n");

/**
 * The operator's standing approval for live checks that spend money outside the verify session,
 * for example agent runs inside a scratch copy of the app. The amount applies to each verify session, fix rounds included.
 * The plan step reads it so it plans those checks without cost conditions; the verify step reads it so it runs them.
 */
export function liveCheckSpendInstruction(usd: number, role: "plan" | "verify"): string {
  if (role === "plan") {
    return [
      `The operator approves spending up to $${usd} in each verify session on live checks that cost money outside that session, for example agent runs inside a scratch copy of the app. Nobody needs to ask for this spend.`,
      "Plan such checks without conditions: do not write that a check depends on approval of its cost. Give the expected cost of each such check. If the ones you plan add up to more than the allowance, say so in the verification plan, so the operator can decide when they approve it.",
    ].join("\n");
  }
  return [
    `The operator approves spending up to $${usd} in this verify session on live checks that cost money outside your own session, for example agent runs inside a scratch copy of the app. You do not need to ask for this spend, and nothing else tracks it, so keep your own running total.`,
    "Estimate the cost of each such check before you run it. If the checks you plan add up to at most this amount, run all of them without asking. Where the verification plan says a check depends on approval of its cost, this statement is that approval.",
    "A check skipped for cost while the total stays within this amount counts as fail. Before a check that would take the total past this amount, call the `ask_operator` tool.",
  ].join("\n");
}

/** Tells the verify agent where it may write. */
export function verifyWriteInstruction(evidenceDir: string): string {
  return [
    `The evidence folder is: ${evidenceDir}`,
    `The file edit tools may write only there, and the worktree must not change: do not edit, create or delete files in it, and do not commit. In the evidence folder, do not change a file the implementer saved; add new files instead.`,
    `Save the output of each check by running it through the factory \`${SAVE_CHECK_TOOL}\` tool (the command and a log name in the evidence folder): factory writes the command first and the exit code last. Other captured output can go into the evidence folder from the shell; a log written that way carries no exit code. Factory compares the worktree before and after your session and blocks the run if anything differs. Do not edit task files or run \`backlog\` commands.`,
    `${RESERVED_NAMES_DESCRIPTION}.`,
  ].join("\n");
}

/** Tells the verify agent to rerun the project's test command and report it. */
export function verifyTestInstruction(testCommand: string): string {
  return [
    `Rerun the project's test command as a backstop and report it in \`testRun\`: \`${testCommand}\``,
    `Run it through the factory \`${SAVE_CHECK_TOOL}\` tool so its full output is saved in the evidence folder with the command and exit code. Set \`testRun.transcript\` to that log's path relative to the evidence folder, \`testRun.exitCode\` to the exit code the tool returned and \`testRun.command\` to what you ran.`,
    "When the exit code is not 0, list every failing test in `testRun.failures`, each named as it appears in the transcript. Factory reruns those tests on the base commit. A failure that does not also fail there goes back to the implementer to fix in a new round; also set `testRun.excerpt` to the lines of the output that show those failures. Factory also blocks the run when the file is missing or `testRun` is absent.",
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
  /** Project config `verify.liveCheckUsd`: the approved spend on live checks outside the session. */
  liveCheckUsd: number;
  /** The verification plan the operator approved at the plan step. */
  verificationPlan?: string;
  /** The scenario steps of the approved plan with the ids of their shoulds; when there are some, verify answers each by id. */
  stepShoulds?: readonly { ref: string; scenario: string; spec: string; step: number; text: string }[];
  /** Added when an earlier attempt of the step was interrupted. */
  resumeNote?: string;
  /** Set for a feature merge run: the subtasks the combined diff came from. */
  featureMerge?: FeatureMergeContext;
  /** The run's open problems and choices from earlier rounds and the operator's statements; absent or empty in round 1. */
  threads?: ThreadsContext;
}

/** What verify is told about the listed threads: it reads them and does not write them out again. */
export const THREADS_VERIFY_INSTRUCTION =
  "The problems and choices above were raised in earlier rounds and are still open; the reviewer answers them, not you. Take them into account when you check the change, and do not restate any of them in your report. The operator's statements are what the operator asked for.";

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
  lines.push("## Verification plan", input.verificationPlan?.trim() || NO_VERIFICATION_PLAN_NOTE, "");
  if (input.featureMerge) lines.push("## Feature merge", ...featureMergeLines(task.id, input.featureMerge), "There is no implementer verification plan for this run: work out the checks from the criteria and the combined diff.", "");
  lines.push(...threadsBlock(input.threads, THREADS_VERIFY_INSTRUCTION));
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
  const steps = input.stepShoulds ?? [];
  if (steps.length > 0) lines.push(...stepShouldLines(steps));
  lines.push(VERIFY_GUIDANCE_INSTRUCTION, "", steps.length > 0 ? VERIFY_REPORT_INSTRUCTION.replace(WALKTHROUGH_INSTRUCTION, STEP_VERDICTS_INSTRUCTION) : VERIFY_REPORT_INSTRUCTION, "");
  lines.push(liveCheckSpendInstruction(input.liveCheckUsd, "verify"), "");
  if (input.testCommand) lines.push(verifyTestInstruction(input.testCommand), "");
  lines.push(
    verifyWriteInstruction(input.evidenceDir),
    "",
    ASK_OPERATOR_INSTRUCTION,
    NO_BACKGROUND_INSTRUCTION,
    "",
    `Finish with the structured report: \`writeUp\` (markdown for the operator, including how you exercised the app and anything the repo's guidance lacks), \`criteria\` (one entry per acceptance criterion and definition of done item, numbered as above, each with a result, the artifacts that show it and a note; add \`checkAfterMerge\` (what to check, and when or where) only to an item that can be checked only after the change is merged), \`checks\` (the regression and working-agreement checks you ran, each with a result and artifacts)${input.testCommand ? " and `testRun`" : ""}.`,
  );
  if (input.resumeNote) lines.push("", input.resumeNote);
  return lines.join("\n");
}
