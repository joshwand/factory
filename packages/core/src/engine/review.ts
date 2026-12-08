import { z } from "zod";
import type { TaskDetail } from "../backlog/schemas.js";
import { REVIEW_VERIFY_WRITEUP_MAX_CHARS, VERIFICATION_PLAN_FILE, reviewNotesHeading } from "./constants.js";
import { capDiff } from "./prompt.js";
import { featureMergeLines, type FeatureMergeContext } from "./feature-merge.js";
import { numberItems } from "./task-items.js";
import type { VerifyReport } from "./verify-report.js";

/** The structured result of a review session: a markdown review, one flag and a short summary for the task notes. */
export const reviewReportSchema = z.object({
  review: z.string().min(1).describe("The full review as markdown, for the human who reads the change next"),
  blocking: z
    .boolean()
    .describe("True when anything in the review should stop the change from being merged as it is, false when it can merge"),
  summary: z.string().min(1).describe("One to three plain sentences that say what the review found, for the task notes"),
});
export type ReviewReport = z.infer<typeof reviewReportSchema>;

export const REVIEW_JOBS_INSTRUCTION = [
  "You are the review step: an adversarial reviewer on a different model from the implementer. You have read-only tools (Read, Grep, Glob) and cannot change anything; the diff is below. Your jobs:",
  "1. Check the diff against the task: each acceptance criterion and each definition of done item. Say which are met, which are not and which the diff does not show.",
  "2. Read the project's CLAUDE.md and AGENTS.md (from the worktree root; if neither exists, say so) and check the diff against their rules. Name each rule the diff breaks.",
  "3. Call out every change the task did not ask for: files, behaviour, refactors, deleted code or comments, new dependencies. Say whether each is harmless or should come out.",
  "4. Note what the verification plan missed: edge cases, entry points, regressions or evidence the plan did not cover.",
  "5. Look for bugs, missing error handling and tests that would not catch a break. Read the files around the diff, not only the diff.",
  "Treat the implementer's own claims and the verify results as claims to test, not as facts.",
].join("\n");

export const REVIEW_REPORT_INSTRUCTION =
  "Finish with the structured result: `review` (the full review as markdown, with a heading for each of the five jobs above), `blocking` (true when anything in the review blocks merging: an unmet criterion, a broken rule, a bug, an unrequested change that must come out; false otherwise) and `summary` (one to three sentences for the task notes).";

export interface ReviewPromptInput {
  task: TaskDetail;
  /** The run's base commit, in full. */
  baseSha: string;
  /** Output of `git diff` against the base commit. */
  diff: string;
  /** The saved verify report, when there is a valid one. */
  verifyReport?: VerifyReport;
  /** The review of the round before, when this is a later round: the reviewer says whether each blocking finding was addressed. */
  previousReview?: { round: number; markdown: string };
  /** Added when an earlier attempt of the step was interrupted. */
  resumeNote?: string;
  /** Set for a feature merge run: the subtasks the combined diff came from. */
  featureMerge?: FeatureMergeContext;
}

export const PREVIOUS_REVIEW_INSTRUCTION =
  "This change was sent back after the review above and has been fixed since. Add a heading \"Earlier blocking findings\" to your review: list each blocking finding of the previous review and say whether the diff now addresses it (addressed, partly addressed or not addressed, with the evidence). Findings that are still open keep the review blocking.";

/** The verify results as prompt text. */
export function formatVerifyResults(report: VerifyReport | undefined): string {
  if (!report) return "No valid verify report was saved for this run.";
  const writeUp =
    report.writeUp.length > REVIEW_VERIFY_WRITEUP_MAX_CHARS
      ? `${report.writeUp.slice(0, REVIEW_VERIFY_WRITEUP_MAX_CHARS)}\n\n[write-up truncated]`
      : report.writeUp;
  const criteria = report.criteria.map((c) => `- ${c.kind === "ac" ? "Acceptance criterion" : "Definition of done item"} ${c.number}: ${c.result}. ${c.note}`);
  const checks = report.checks.map((c) => `- ${c.name}: ${c.result}. ${c.note}`);
  const testRun = report.testRun ? `Test rerun: \`${report.testRun.command}\` exited ${report.testRun.exitCode}.` : "No test rerun was reported.";
  return [writeUp, "", "Results by item:", ...criteria, "", "Checks:", ...(checks.length ? checks : ["- (none)"]), "", testRun].join("\n");
}

/**
 * Review prompt: the task as the implementer saw it, the verification plan, the diff against base and
 * the verify results. The diff is in the prompt because the reviewer has no shell to run git with.
 */
export function buildReviewPrompt(input: ReviewPromptInput): string {
  const { task } = input;
  const lines = [`Review ${task.id}: ${task.title}`, "", REVIEW_JOBS_INSTRUCTION, ""];
  if (task.description) lines.push("## Description", task.description, "");
  const criteria = numberItems("ac", task.acceptanceCriteria);
  if (criteria.length) lines.push("## Acceptance criteria", ...criteria.map((c) => `${c.number}. ${c.text}`), "");
  const dod = numberItems("dod", task.definitionOfDone);
  if (dod.length) lines.push("## Definition of done", ...dod.map((c) => `${c.number}. ${c.text}`), "");
  const plan = task.implementationPlan?.trim();
  lines.push(
    "## Verification plan",
    plan
      ? `The implementer's plan from before coding is saved as ${VERIFICATION_PLAN_FILE} in the run's evidence folder. The task's implementation plan field follows.`
      : "The task has no implementation plan field. Judge the plan from what the verify results say.",
    ...(plan ? ["", plan] : []),
    "",
    ...(input.previousReview
      ? [
          `## Previous review (round ${input.previousReview.round})`,
          input.previousReview.markdown.trim(),
          "",
          PREVIOUS_REVIEW_INSTRUCTION,
          "",
        ]
      : []),
    ...(input.featureMerge ? ["## Feature merge", ...featureMergeLines(task.id, input.featureMerge), ""] : []),
    "## Verify results",
    formatVerifyResults(input.verifyReport),
    "",
    `## Diff against the base commit ${input.baseSha}`,
    input.diff.trim() ? capDiff(input.diff, input.baseSha) : "(no changes)",
    "",
    "Your working directory is the run's worktree with the change applied, so you can read any file with Read, Grep and Glob.",
    "",
    REVIEW_REPORT_INSTRUCTION,
  );
  if (input.resumeNote) lines.push("", input.resumeNote);
  return lines.join("\n");
}

/** Notes block for a finished review: the flag and the reviewer's summary. */
export function formatReviewNotes(runId: number, model: string, report: ReviewReport): string {
  return [reviewNotesHeading(runId, report.blocking, model), report.summary.trim()].join("\n");
}
