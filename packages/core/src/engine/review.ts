import { z } from "zod";
import type { TaskDetail } from "../backlog/schemas.js";
import { DECISION_SEVERITIES, NEXT_NOBODY, REVIEW_NEXT_VALUES, REVIEW_THREAD_STATUSES, REVIEW_VERIFY_WRITEUP_MAX_CHARS, STATEMENT_NEXT, reviewNotesHeading } from "./constants.js";
import { threadsBlock, type ThreadsContext } from "./threads.js";
import { NO_VERIFICATION_PLAN_NOTE, capDiff } from "./prompt.js";
import { featureMergeLines, type FeatureMergeContext } from "./feature-merge.js";
import { numberItems } from "./task-items.js";
import type { VerifyReport } from "./verify-report.js";

/** The three groups a problem falls in, most serious first (evidence-presentation.md, Problems). */
export const PROBLEM_GROUPS = ["wrong or missing", "incomplete", "unobserved or weakly checked"] as const;
export type ProblemGroup = (typeof PROBLEM_GROUPS)[number];

/** The text a decision carries in `requirement` when no requirement asked for it. */
export const NOT_ASKED_FOR = "not asked for";

const severitySchema = z.enum(DECISION_SEVERITIES).describe("red: blocks the merge or changes what was built; yellow: should be settled, may become a follow-up; green: minor");

/** One problem in the expected, actual, comments and proposed fix shape. */
export const reviewProblemSchema = z.object({
  title: z.string().min(1).describe("A sentence with a subject saying what is wrong"),
  severity: severitySchema,
  group: z
    .enum(PROBLEM_GROUPS)
    .describe("wrong or missing: a bug, or a required item not done; incomplete: done in part, or met in wording but not in intent; unobserved or weakly checked: not shown, shown only by reading where more is needed, or proved by a test that could not fail"),
  next: z
    .enum(REVIEW_NEXT_VALUES)
    .describe(
      `Who acts next on it: ${STATEMENT_NEXT.fix} (the fix agent can change the code or tests to resolve it; a problem that says "fix this, or confirm it is intended" goes here), ${STATEMENT_NEXT.verify} (the verify step has to show or check something it did not), ${STATEMENT_NEXT.operator} (only the operator can close it: a criterion that depends on their judgment, their machine or their ruling), ${STATEMENT_NEXT.later} (can be checked only after merge, or is follow-up work outside this task), ${NEXT_NOBODY} (shown for information; nobody has to act)`,
    ),
  requirements: z.array(z.string().min(1)).describe("The requirements it touches, each as an id and short name; an empty list when the problem is a defect the spec did not anticipate"),
  expected: z.string().describe("What the requirement or plan called for; empty when there is nothing to compare against"),
  actual: z.string().min(1).describe("What the run did or showed"),
  comments: z.string().describe("Only when it adds something, including where you disagree with the verify report or the evidence shows verify was wrong; otherwise empty"),
  proposedFix: z.string().min(1).describe("What would resolve it"),
  checkAfterMerge: z.string().optional().describe("Only when the requirement can be checked only after the change is merged: what to check, and when or where it becomes checkable. Leave out otherwise"),
  replaces: z.array(z.string().min(1)).optional().describe("Ids of listed earlier problems of yours that this one stands in for: a new severity or wording, or a split or merge. Empty for a new problem"),
});
export type ReviewProblem = z.infer<typeof reviewProblemSchema>;

/** A choice the agent made in the change that the reviewer may overrule. */
export const reviewDecisionSchema = z.object({
  text: z.string().min(1).describe("The decision, as a sentence"),
  severity: severitySchema,
  requirement: z.string().min(1).describe(`The requirement it belongs to, as an id and short name, or "${NOT_ASKED_FOR}"`),
  context: z.string().describe("One line of context"),
  replaces: z.array(z.string().min(1)).optional().describe("Ids of listed earlier choices of yours that this one stands in for. Empty for a new choice"),
});
export type ReviewDecision = z.infer<typeof reviewDecisionSchema>;

/** A verdict on one open problem or choice that an earlier round raised and the prompt listed. */
export const threadVerdictSchema = z.object({
  id: z.string().min(1).describe("The id of a listed problem or choice, such as s12"),
  status: z.enum(REVIEW_THREAD_STATUSES).describe("confirmed: the problem is fixed, or the choice stands; partly addressed; not addressed; withdrawn: you take back your own listed problem or choice"),
  note: z.string().describe("What the diff now shows about it, briefly"),
});
export type ThreadVerdict = z.infer<typeof threadVerdictSchema>;

/**
 * The structured result of a review session: problems and agent decisions in the evidence page's shape,
 * a markdown review, one flag and a short summary for the task notes. A report stored before problems and
 * decisions existed still parses, with both empty.
 */
export const reviewReportSchema = z.object({
  problems: z.array(reviewProblemSchema).default([]).describe("Every problem the review found, most serious first; an empty list when there are none"),
  decisions: z.array(reviewDecisionSchema).default([]).describe("The choices the agent made that the reviewer may overrule: readings of an ambiguous requirement, scope calls, user-visible formats, changes the task did not ask for. Not plain bugs, and not keeping existing behavior"),
  threadVerdicts: z.array(threadVerdictSchema).default([]).describe("One verdict for each problem or choice the prompt listed from earlier rounds, by id; an empty list when none were listed"),
  review: z.string().min(1).describe("The review as markdown: this round's new problems in full and any disagreement with the verify report. Do not restate a problem or choice the prompt listed"),
  summary: z.string().min(1).describe("One to three plain sentences that say what the review found, for the task notes"),
});
export type ReviewReport = z.infer<typeof reviewReportSchema>;

/**
 * A review as stored: reports saved before `next` existed have no `next` on their problems and carry the
 * `blocking` flag the review used to return. Factory reads every stored review with this schema.
 */
export const storedReviewReportSchema = reviewReportSchema.extend({
  problems: z.array(reviewProblemSchema.extend({ next: z.enum(REVIEW_NEXT_VALUES).optional() })).default([]),
  blocking: z.boolean().optional(),
});
export type StoredReviewReport = z.infer<typeof storedReviewReportSchema>;
/** One problem of a stored review: `next` is absent on a review saved before it existed. */
export type StoredReviewProblem = StoredReviewReport["problems"][number];

export const REVIEW_JOBS_INSTRUCTION = [
  "You are the review step: an adversarial reviewer on a different model from the implementer. You have read-only tools (Read, Grep, Glob) and cannot change anything; the diff is below. Your jobs:",
  "1. Check the diff against the task's acceptance criteria and definition of done items, looking for gaps only: report each one the diff does not meet, meets in wording but not in intent, or does not show. Verify already reports a result for every criterion, so do not give a verdict for each one. Where you disagree with the verify report, or the evidence shows it was wrong, say so in that problem's comments.",
  "2. Read the project's CLAUDE.md and AGENTS.md (from the worktree root; if neither exists, say so) and check the diff against their rules. Name each rule the diff breaks.",
  "3. Call out every change the task did not ask for: files, behaviour, refactors, deleted code or comments, new dependencies. Say whether each is harmless or should come out.",
  "4. Note what the verification plan missed: edge cases, entry points, regressions or evidence the plan did not cover.",
  "5. Look for bugs, missing error handling and tests that would not catch a break. Read the files around the diff, not only the diff.",
  "Treat the implementer's own claims and the verify results as claims to test, not as facts.",
].join("\n");

const NEXT_INSTRUCTION = [
  "- `next` on each problem says who acts on it. Factory starts a fix round only for a red problem addressed to fix, so choose it with care:",
  `  - \`${STATEMENT_NEXT.fix}\`: the fix agent can resolve it by changing the code, tests or docs. A problem that says "fix this, or confirm it is intended" is addressed to fix, and the operator can close it by accepting it as it is.`,
  `  - \`${STATEMENT_NEXT.verify}\`: the verify step has to show or check something it did not (a gap in the checking).`,
  `  - \`${STATEMENT_NEXT.operator}\`: only the operator can close it. Example: a criterion that needs the operator's judgment, such as "the operator must confirm the wording in the task", or a check that has to run on the operator's own machine. A fix agent cannot help with these.`,
  `  - \`${STATEMENT_NEXT.later}\`: it can be checked only after merge, or it is follow-up work outside this task.`,
  `  - \`${NEXT_NOBODY}\`: shown for information; nobody has to act.`,
  "  A problem you list that nobody addresses stays open, so list only what you want the run to carry forward.",
].join("\n");

export const REVIEW_REPORT_INSTRUCTION = [
  "Finish with the structured result:",
  `- \`problems\`: one entry per problem, most serious first, each with a title (a sentence with a subject saying what is wrong), a severity (red blocks the merge or changes what was built, yellow should be settled, green is minor), a group (${PROBLEM_GROUPS.join("; ")}), who acts next (\`next\`, below), the requirements it touches (each as an id and short name, or an empty list when none), expected, actual, comments and a proposed fix. You cannot make the fix; propose it. Add \`checkAfterMerge\` (what to check, and when or where) only for a requirement that can be checked only after merge. To change the severity or wording of a problem the prompt listed, write a new problem whose \`replaces\` lists the old id; to split one, write several problems that each list the old id; to merge, write one problem that lists all the old ids. Leave \`replaces\` empty for a new problem.`,
  NEXT_INSTRUCTION,
  `- \`decisions\`: the choices the agent made that the reviewer may overrule: readings of an ambiguous requirement, scope calls, user-visible formats and changes the task did not ask for (use "${NOT_ASKED_FOR}" as the requirement then). Each has a severity, a requirement and one line of context. Leave out plain bugs, which are problems, and unchanged behavior. To change a listed choice of yours, write a new one whose \`replaces\` lists the old id.`,
  "- `review`: markdown with a heading for each of the five jobs above. It repeats only this round's new problems from the problems list in full, and never a problem or choice the prompt listed from an earlier round. State each disagreement with the verify report.",
  "- `summary`: one to three sentences for the task notes.",
].join("\n");

export interface ReviewPromptInput {
  task: TaskDetail;
  /** The run's base commit, in full. */
  baseSha: string;
  /** Output of `git diff` against the base commit. */
  diff: string;
  /** The verification plan the operator approved at the plan step. */
  verificationPlan?: string;
  /** The saved verify report, when there is a valid one. */
  verifyReport?: VerifyReport;
  /** The run's open problems and choices from earlier rounds and the operator's statements; absent or empty in round 1. */
  threads?: ThreadsContext;
  evidenceDir?: string;
  /** Added when an earlier attempt of the step was interrupted. */
  resumeNote?: string;
  /** Set for a feature merge run: the subtasks the combined diff came from. */
  featureMerge?: FeatureMergeContext;
}

export const THREADS_REVIEW_INSTRUCTION = [
  "Give one entry in `threadVerdicts` for each problem or choice listed above, by its id: confirmed (a problem is fixed, or a choice stands), partly addressed or not addressed, with a short note on what the diff shows. Do not restate a listed problem in `problems` or in `review`, except to change it: to change the severity or wording of a listed problem, write a new problem in `problems` whose `replaces` lists the old id; to split one, write several that each replace the old id; to merge, write one that replaces all the old ids. Give no `threadVerdicts` entry for an id you replace. You can replace only problems and choices you wrote yourself, and you can take back one of your own listed problems or choices with `withdrawn`. A verdict never replaces the problem it answers. Use an id only from the list above. A listed problem you do not confirm stays open. The operator's statements are context only, with no id: give them no `threadVerdicts` entry. They are what the operator asked for; do not report a change they asked for as unrequested.",
].join("\n");

/** The verify results as prompt text. */
export function formatVerifyResults(report: VerifyReport | undefined): string {
  if (!report) return "No valid verify report was saved for this run.";
  const writeUp =
    report.writeUp.length > REVIEW_VERIFY_WRITEUP_MAX_CHARS
      ? `${report.writeUp.slice(0, REVIEW_VERIFY_WRITEUP_MAX_CHARS)}\n\n[write-up truncated]`
      : report.writeUp;
  const criteria = report.criteria.map((c) => `- ${c.kind === "ac" ? "Acceptance criterion" : "Definition of done item"} ${c.number}: ${c.status}, method ${c.method}. ${c.note}${c.proof.trim() ? ` Proof: "${c.proof.trim()}"` : ""}`);
  const checks = report.checks.map((c) => `- ${c.name}: ${c.status}, method ${c.method}. ${c.note}`);
  const testRun = report.testRun ? `Test rerun: \`${report.testRun.command}\` exited ${report.testRun.exitCode} (log: ${report.testRun.transcript} in the evidence folder).` : "No test rerun was reported.";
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
  lines.push(
    "## Verification plan",
    input.verificationPlan?.trim() || NO_VERIFICATION_PLAN_NOTE,
    "",
    ...(input.featureMerge ? ["## Feature merge", ...featureMergeLines(task.id, input.featureMerge), ""] : []),
    "## Verify results",
    ...(input.evidenceDir ? [
      "Verify saves artifacts outside the worktree. Resolve cited relative paths under this round’s evidence directory:",
      input.evidenceDir,
      "Check there before reporting missing evidence. Distinguish a read failure from a missing file.",
    ] : []),
    formatVerifyResults(input.verifyReport),
    "",
    ...threadsBlock(input.threads, THREADS_REVIEW_INSTRUCTION),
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

/** Notes block for a finished review: whether it blocks merging (an open red problem exists) and the reviewer's summary. */
export function formatReviewNotes(runId: number, model: string, report: Pick<ReviewReport, "summary">, blocking: boolean): string {
  return [reviewNotesHeading(runId, blocking, model), report.summary.trim()].join("\n");
}
