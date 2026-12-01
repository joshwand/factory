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
    .describe("The verification plan written before coding, as markdown, updated if the work changed it"),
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
  "Finish with a structured summary: `changed` (what changed), `verified` (what you verified and how), `left` (what is left), `verificationPlan` (your verification plan, as written before coding and corrected if the work changed it) and `evidence` (the files you saved in the evidence folder, one per line, each with what it shows).";

export const VERIFICATION_PLAN_INSTRUCTION = [
  "Before you write any code, write a verification plan. It covers:",
  "- how each acceptance criterion and each definition of done item will be shown;",
  "- the edge cases you expect (empty or invalid input, error paths, other entry points to the same feature);",
  "- nearby features to re-check for regressions, including ones the test suite does not cover;",
  "- the evidence each check should produce (test output, a log, a screenshot, a transcript).",
  "The plan is judged against the finished work later, so write it first and do not rewrite it to match what you built. If you change it during the work, say what changed and why in the plan itself.",
].join("\n");

export const VERIFICATION_PLAN_DECISION_INSTRUCTION =
  "If the plan involves a material product, architecture or workflow decision, call the `ask_operator` tool with the decision and your recommended option before you start coding, and end your turn.";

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
