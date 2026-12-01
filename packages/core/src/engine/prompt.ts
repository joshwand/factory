import { z } from "zod";
import type { TaskDetail } from "../backlog/schemas.js";
import { notesSessionHeading } from "./constants.js";

/** Structured final output requested from the implement session. */
export const implementSummarySchema = z.object({
  changed: z.string().describe("What changed"),
  verified: z.string().describe("What was verified, and how"),
  left: z.string().describe("What is left to do, or an empty string when nothing"),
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
  "Finish with a structured summary: `changed` (what changed), `verified` (what you verified and how) and `left` (what is left).";

export const ASK_OPERATOR_INSTRUCTION =
  "When you hit a material decision, an unexpected scope change or a missing precondition, call the `ask_operator` tool and end your turn instead of guessing, narrowing the task or substituting an easier one.";

/** Implement prompt: title, description, acceptance criteria, definition of done, references and instructions. */
export function buildImplementPrompt(task: TaskDetail, resumeNote?: string): string {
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
