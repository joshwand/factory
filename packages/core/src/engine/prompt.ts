import { z } from "zod";
import type { TaskDetail } from "../backlog/schemas.js";
import { notesSessionHeading } from "./constants.js";

/** Structured final output requested from the implement session. */
export const implementSummarySchema = z.object({
  changed: z.string().describe("What changed"),
  verified: z.string().describe("What was verified, and how"),
  left: z.string().describe("What is left to do, or an empty string when nothing"),
  verificationPlan: z
    .string()
    .describe("The final verification plan as markdown: the one saved before coding, with any later change marked as a change"),
  evidence: z
    .string()
    .describe("The files saved in the run's evidence folder, one per line, each with what it shows"),
});
export type ImplementSummary = z.infer<typeof implementSummarySchema>;

function items(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((i: { text?: unknown } | null) => (typeof i?.text === "string" ? i.text : ""))
    .filter((t) => t.length > 0);
}

export const IMPLEMENT_COMMIT_INSTRUCTION =
  "Commit your work on the current branch at checkpoints (do not push, do not switch branches).";
export const IMPLEMENT_SUMMARY_INSTRUCTION =
  "Finish with a structured summary: `changed` (what changed), `verified` (what you verified and how), `left` (what is left), `verificationPlan` (the final version of your verification plan: the plan you saved before coding, with any later change marked as a change, written as a plan and not as a report of results) and `evidence` (the files you saved in the evidence folder, one per line, each with what it shows).";

/** File in the run's evidence folder that holds the plan as it was before coding. */
export const VERIFICATION_PLAN_FILE = "verification-plan.md";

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
  "The task already has an implementation plan (above). Build your verification plan on it: keep what it asks for and add what it misses. Factory keeps the existing text and records your plan after it.";

/**
 * The text to store as the task's plan after a run: the existing plan kept as it is, followed by
 * this run's plan under its own heading. A plan that is already stored is not added again.
 */
export function mergeImplementationPlan(existing: string | null | undefined, runId: number, plan: string): string {
  const current = existing?.trim() ?? "";
  const next = plan.trim();
  if (!current) return next;
  if (current.includes(next)) return current;
  return `${current}\n\n## Run ${runId} verification plan\n\n${next}`;
}

/** Tells the agent where to save the output of the checks it runs. */
export function evidenceInstruction(evidenceDir: string): string {
  return [
    `Save the output of the checks you run (tests, lint, type check, and anything else the plan calls for) as files in the evidence folder: ${evidenceDir}`,
    "Write them from the shell, for example `<command> 2>&1 | tee <evidence folder>/<name>.log`; the file edit tools are limited to the worktree. Name each file for what it shows. A claim that a check passed is not accepted without its saved output.",
  ].join("\n");
}

export const ASK_OPERATOR_INSTRUCTION =
  "When you hit a material decision, an unexpected scope change or a missing precondition, call the `ask_operator` tool and end your turn instead of guessing, narrowing the task or substituting an easier one.";

/** Implement prompt: title, description, acceptance criteria, definition of done, references and instructions. */
export function buildImplementPrompt(task: TaskDetail, evidenceDir: string, resumeNote?: string): string {
  const lines = [`Implement ${task.id}: ${task.title}`, ""];
  if (task.description) lines.push("## Description", task.description, "");
  const criteria = items(task.acceptanceCriteria);
  if (criteria.length) lines.push("## Acceptance criteria", ...criteria.map((c, i) => `${i + 1}. ${c}`), "");
  const dod = items(task.definitionOfDone);
  if (dod.length) lines.push("## Definition of done", ...dod.map((c, i) => `${i + 1}. ${c}`), "");
  const existingPlan = task.implementationPlan?.trim();
  if (existingPlan) lines.push(EXISTING_PLAN_HEADING, existingPlan, "", EXISTING_PLAN_INSTRUCTION, "");
  const references = (task.references ?? []).filter((r) => r.length > 0);
  if (references.length) lines.push("## References", ...references.map((r) => `- ${r}`), "");
  lines.push(
    "Factory owns task status and notes: do not edit task files or run `backlog` commands.",
    IMPLEMENT_COMMIT_INSTRUCTION,
    ASK_OPERATOR_INSTRUCTION,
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
export function formatMissingSummaryNotes(sessionId: string, failure: string | undefined, resultText: string | null): string {
  return [
    notesSessionHeading(sessionId),
    `Structured summary was missing${failure ? ` (${failure})` : ""}.`,
    `Result: ${resultText && resultText.trim() ? resultText.trim() : "(no result text)"}`,
  ].join("\n");
}
