import { open } from "node:fs/promises";
import { z } from "zod";
import { featureMergeLines, type FeatureMergeContext } from "./feature-merge.js";
import { threadsPromptSection, type ThreadsContext } from "./threads.js";
import { FIX_SOURCE, VERIFY_FIX_EXCERPT_MAX_CHARS, VERIFY_FIX_MAX_TEST_NAMES, type FixSource } from "./constants.js";
import { ASK_OPERATOR_INSTRUCTION, IMPLEMENT_COMMIT_INSTRUCTION, LEAVE_LIVE_DEMO_INSTRUCTION, NO_BACKGROUND_INSTRUCTION, USE_SUBAGENTS_INSTRUCTION, evidenceInstruction, implementSummarySchema } from "./prompt.js";

/** The text a fix step acts on and where it came from; a send-back comment from a human uses the same shape. */
export interface FixInput {
  text: string;
  source: FixSource;
}

/** Structured final output of a fix session: the same fields as the implement summary. */
export const fixSummarySchema = implementSummarySchema;
export type FixSummary = z.infer<typeof fixSummarySchema>;

export const FIX_SUMMARY_INSTRUCTION =
  "Finish with a structured summary for this round: `changed` (what you changed in this round), `verified` (what you verified and how), `left` (what is left, or an empty string) and `evidence` (the files you saved in the evidence folder this round, one per line, each with what it shows).";

const SOURCE_HEADING: Readonly<Record<FixSource, string>> = {
  [FIX_SOURCE.review]: "## Review to address",
  [FIX_SOURCE.verify]: "## Failing test rerun to fix",
  [FIX_SOURCE.human]: "## Comment from the human reviewer",
  [FIX_SOURCE.conflict]: "## Merge conflict to resolve",
};

const SOURCE_INSTRUCTION: Readonly<Record<FixSource, string>> = {
  [FIX_SOURCE.review]:
    "An adversarial reviewer on a different model read your change; its full review is below. Address each blocking finding in it. If you disagree with a finding, fix what you can and say why in your summary instead of ignoring it.",
  [FIX_SOURCE.verify]:
    "The verify step reran the project's test command on your change and it failed; the details are below. Rerun the command, find the cause and fix it. Do not weaken, skip or delete tests to make them pass, unless a test is wrong for the behavior this task asks for, and then say so in your summary. Commit the fix.",
  [FIX_SOURCE.human]:
    "The human who reviewed your change sent it back with the comment below. Address each point in it. If you disagree with a point, say why in your summary instead of ignoring it.",
  [FIX_SOURCE.conflict]:
    "The base branch moved while you worked, and merging it into your branch hit conflicts. Resolve them as described below and commit the merge.",
};

const SOURCE_LABEL: Readonly<Record<FixSource, string>> = {
  [FIX_SOURCE.review]: "review",
  [FIX_SOURCE.verify]: "failed verify",
  [FIX_SOURCE.human]: "human comment",
  [FIX_SOURCE.conflict]: "merge conflict",
};

export interface FixPromptInput {
  taskId: string;
  title: string;
  round: number;
  fix: FixInput;
  evidenceDir: string;
  /** Added when an earlier attempt of the step was interrupted. */
  resumeNote?: string;
  /** Set for a feature merge run, whose fix session starts fresh: the parent task and its subtasks. */
  featureMerge?: FeatureMergeContext;
  /** The run's open problems and choices from earlier rounds and the operator's statements; absent or empty in round 1. */
  threads?: ThreadsContext;
}

/** What the fix agent is told about the listed threads. */
export const THREADS_FIX_INSTRUCTION =
  "The problems listed above were raised in earlier rounds and are still open. Fix each one addressed to fix, along with the rest of this round's input; if you disagree with one, say why in your summary instead of ignoring it. The operator's statements are what the operator asked for.";

/**
 * Fix prompt for a session that resumes the implement (or an earlier fix) session: the review or the
 * human's comment, what to do with it, where to save this round's evidence and the summary to return.
 */
export function buildFixPrompt(input: FixPromptInput): string {
  const { fix } = input;
  const section = input.threads
    ? threadsPromptSection(input.threads, { splitFix: true, skipOperatorRound: fix.source === FIX_SOURCE.human ? input.round : undefined })
    : "";
  const threadsLines = section ? [section, "", THREADS_FIX_INSTRUCTION, ""] : [];
  const lines = [
    `Fix round ${input.round} of ${input.taskId}: ${input.title}`,
    "",
    SOURCE_INSTRUCTION[fix.source],
    "",
    SOURCE_HEADING[fix.source],
    fix.text.trim(),
    "",
    ...threadsLines,
    "Factory owns task status and notes: do not edit task files or run `backlog` commands.",
    `${IMPLEMENT_COMMIT_INSTRUCTION} Commit the fixes of this round before you finish.`,
    ASK_OPERATOR_INSTRUCTION,
    NO_BACKGROUND_INSTRUCTION,
    LEAVE_LIVE_DEMO_INSTRUCTION,
    USE_SUBAGENTS_INSTRUCTION,
    "",
    evidenceInstruction(input.evidenceDir),
    "",
    `When you are done, factory verifies and reviews the change again as round ${input.round}. ${FIX_SUMMARY_INSTRUCTION}`,
  ];
  if (input.featureMerge) lines.splice(2, 0, ...featureMergeLines(input.taskId, input.featureMerge), "");
  if (input.resumeNote) lines.push("", input.resumeNote);
  return lines.join("\n");
}

/** Heading of the notes block for a fix round. */
export const fixNotesHeading = (round: number, source: FixSource, sessionId: string): string =>
  `Fix round ${round} (${SOURCE_LABEL[source]}), session ${sessionId}:`;

/** Notes block for a finished fix session with a valid structured summary. */
export function formatFixNotes(round: number, source: FixSource, sessionId: string, summary: FixSummary): string {
  return [
    fixNotesHeading(round, source, sessionId),
    `Changed: ${summary.changed}`,
    `Verified: ${summary.verified}`,
    `Left: ${summary.left}`,
    `Evidence: ${summary.evidence.trim() || "(none saved)"}`,
  ].join("\n");
}

/** Notes block when the fix session's structured summary is missing or invalid. */
export function formatMissingFixNotes(
  round: number,
  source: FixSource,
  sessionId: string,
  failure: string | undefined,
  resultText: string | null,
): string {
  return [
    fixNotesHeading(round, source, sessionId),
    `Structured summary was missing${failure ? ` (${failure})` : ""}.`,
    `Result: ${resultText && resultText.trim() ? resultText.trim() : "(no result text)"}`,
  ].join("\n");
}

export interface VerifyFailureText {
  command: string;
  exitCode: number;
  /** Failing test names the verify agent reported. */
  failingTests?: readonly string[];
  /** Output lines the verify agent reported as showing the failures. */
  excerpt?: string;
  /** Tail of the saved log, used when the agent gave no excerpt. */
  logTail?: string;
  /** Absolute path of the full saved log. */
  logPath: string;
}

/** The text a fix round for a failing verify test rerun acts on. */
export function verifyFailureFixText(input: VerifyFailureText): string {
  const names = (input.failingTests ?? []).map((n) => n.trim()).filter((n) => n.length > 0);
  const shown = names.slice(0, VERIFY_FIX_MAX_TEST_NAMES);
  const excerpt = input.excerpt?.trim() ? input.excerpt.trim().slice(-VERIFY_FIX_EXCERPT_MAX_CHARS) : undefined;
  const tail = input.logTail?.trim();
  const lines = [`Test command: ${input.command}`, `Exit code: ${input.exitCode}`, ""];
  if (shown.length > 0) {
    lines.push("Failing tests:", ...shown.map((n) => `- ${n}`));
    if (names.length > shown.length) lines.push(`- and ${names.length - shown.length} more`);
  } else lines.push("The verify step reported no failing test names.");
  lines.push("");
  if (excerpt) lines.push("Relevant output:", "```", excerpt, "```");
  else if (tail) lines.push(`End of the saved output (the verify step reported no excerpt):`, "```", tail, "```");
  lines.push("", `The full output is saved in: ${input.logPath}`);
  return lines.join("\n");
}

/** The last `maxBytes` bytes of a log file as text, or undefined when it is empty or cannot be read; reads only the end of a large file. */
export async function readLogTail(file: string, maxBytes: number = VERIFY_FIX_EXCERPT_MAX_CHARS): Promise<string | undefined> {
  try {
    const handle = await open(file, "r");
    try {
      const { size } = await handle.stat();
      const length = Math.min(size, maxBytes);
      if (length === 0) return undefined;
      const buffer = Buffer.alloc(length);
      await handle.read(buffer, 0, length, size - length);
      return buffer.toString("utf8");
    } finally {
      await handle.close();
    }
  } catch {
    return undefined;
  }
}
