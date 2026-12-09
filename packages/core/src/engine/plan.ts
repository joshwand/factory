import { createHash } from "node:crypto";
import { realpath } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { labelPreviousRunPlans } from "../backlog/plan.js";
import type { TaskDetail } from "../backlog/schemas.js";
import { PLAN_VERDICT, planRevisionNote } from "./constants.js";
import { ASK_OPERATOR_INSTRUCTION } from "./prompt.js";
import { numberItems } from "./task-items.js";

const NUL = "\0";
const BACKSLASH = "\\";
const WINDOWS_DRIVE_PATTERN = /^[A-Za-z]:/;
const PARENT_SEGMENT = "..";

/**
 * True when a context path is non-empty, relative to the worktree and stays inside it once its `.`
 * and `..` segments are resolved. A path that exists only through a symlink pointing out of the
 * worktree passes here and is reported as missing by checkContextPaths.
 */
export function isWorktreeRelativePath(candidate: string): boolean {
  if (candidate.trim().length === 0 || candidate.includes(NUL) || candidate.includes(BACKSLASH)) return false;
  if (path.posix.isAbsolute(candidate) || WINDOWS_DRIVE_PATTERN.test(candidate) || candidate === "~" || candidate.startsWith("~/")) return false;
  const normalized = path.posix.normalize(candidate);
  return normalized !== PARENT_SEGMENT && !normalized.startsWith(`${PARENT_SEGMENT}/`) && normalized !== ".";
}

const contextPathSchema = z
  .string()
  .refine(isWorktreeRelativePath, "must be a path relative to the worktree that stays inside it")
  .describe("Path of a file or folder, relative to the worktree root");

/** Methods a verification plan may name for a requirement, from weakest to strongest evidence of user-visible behavior. */
export const VERIFICATION_METHODS = ["observed", "test", "read"] as const;

/** Headings the verification plan uses for its scenario list and its per-requirement methods. */
export const VERIFICATION_SCENARIOS_HEADING = "Scenarios";
export const VERIFICATION_METHODS_HEADING = "Expected methods";

/**
 * What the verification plan must contain beyond the checks themselves. The scenarios feed the evidence
 * page's walkthrough and the methods set the coverage colors, so the operator approves both before coding.
 */
export const VERIFICATION_PLAN_CONTENT_INSTRUCTION = [
  `Under a \`### ${VERIFICATION_SCENARIOS_HEADING}\` heading, list the user scenarios the change affects: each user flow, including error cases and empty cases, as its own entry with a one-line spec and its numbered steps. The "user" is whoever meets the change (for a prompt change, the agent that receives the prompt).`,
  `Under a \`### ${VERIFICATION_METHODS_HEADING}\` heading, name the expected method for every acceptance criterion and every definition of done item by its number: ${VERIFICATION_METHODS.join(", ")} (observed: watched in the real app; test: an automated test assertion; read: code or diff reading).`,
].join(" ");

/** The structured result of a plan session. */
export const planOutputSchema = z
  .object({
    implementationPlan: z.string().min(1).describe("The implementation plan for this run, as markdown: what to change and where, in order"),
    verificationPlan: z
      .string()
      .min(1)
      .describe(
        `This run's verification plan as markdown, in the future tense. It covers every acceptance criterion and every definition of done item by number, the edge cases, the nearby features to re-check and the evidence each check should produce. ${VERIFICATION_PLAN_CONTENT_INSTRUCTION} Use headings of level 3 or deeper inside it`,
      ),
    context: z
      .array(z.object({ path: contextPathSchema, why: z.string().min(1).describe("Why the implementer should read it first") }))
      .describe("Files and folders the implementer should load first (source, tests, memory docs, design sections)"),
    contextEmptyReason: z
      .string()
      .optional()
      .describe("Required when `context` is empty: why the implementer needs no files loaded first"),
    existingPlan: z
      .object({
        verdict: z
          .enum([PLAN_VERDICT.none, PLAN_VERDICT.sufficient, PLAN_VERDICT.insufficient])
          .describe("none when the task has no implementation plan, sufficient when the existing plan is enough for this run as it stands, insufficient otherwise"),
        reason: z.string().min(1).describe("Why you judged it so"),
      })
      .describe("Your verdict on the task's existing implementation plan"),
  })
  .refine((plan) => plan.context.length > 0 || (plan.contextEmptyReason ?? "").trim().length > 0, {
    message: "an empty context list needs `contextEmptyReason`",
    path: ["contextEmptyReason"],
  });
export type PlanOutput = z.infer<typeof planOutputSchema>;

/** What factory stores on the plan step: the agent's output plus the context paths that are not in the worktree. */
export type PlanStepOutput = PlanOutput & { missingContext: string[]; taskDigest?: string };

/** The task fields a plan is made from; the run's status, assignees and comments are left out because factory itself changes them. */
type PlanTaskFields = Pick<TaskDetail, "title" | "description" | "acceptanceCriteria" | "definitionOfDone" | "references" | "implementationPlan">;

/** A hash of the task fields a plan depends on; a different hash later means the task changed after the plan was made. */
export function taskPlanDigest(task: PlanTaskFields): string {
  const fields = {
    title: task.title,
    description: task.description ?? "",
    acceptanceCriteria: task.acceptanceCriteria.map((c) => c.text),
    definitionOfDone: task.definitionOfDone.map((c) => c.text),
    references: task.references,
    implementationPlan: task.implementationPlan?.trim() ?? "",
  };
  return createHash("sha256").update(JSON.stringify(fields)).digest("hex");
}

/** The stored form read back from the store; it trusts what factory itself wrote. */
export const planStepOutputSchema = z.object({
  implementationPlan: z.string(),
  verificationPlan: z.string(),
  context: z.array(z.object({ path: z.string(), why: z.string() })),
  contextEmptyReason: z.string().optional(),
  existingPlan: z.object({ verdict: z.enum([PLAN_VERDICT.none, PLAN_VERDICT.sufficient, PLAN_VERDICT.insufficient]), reason: z.string() }),
  missingContext: z.array(z.string()),
  taskDigest: z.string().optional(),
});

/**
 * The context paths that are not usable in the worktree: not present, or resolving (through a symlink)
 * to somewhere outside it. Order and duplicates follow the input.
 */
export async function missingContextPaths(worktreePath: string, paths: readonly string[]): Promise<string[]> {
  const root = await realpath(worktreePath);
  const missing: string[] = [];
  for (const rel of paths) {
    let inside = false;
    try {
      const real = await realpath(path.join(root, rel));
      inside = real === root || real.startsWith(`${root}${path.sep}`);
    } catch {
      inside = false;
    }
    if (!inside) missing.push(rel);
  }
  return missing;
}

export const PLAN_JOBS_INSTRUCTION = [
  "You are the plan step. You work in a git worktree of the project and have read-only tools: you cannot change files, and nothing you write is saved except your structured result. The operator reads your plan and approves it before anyone writes code.",
  "Read the task and the repo. Judge whether the task's existing implementation plan (if it has one) is enough for this run as it stands, and say why. Either way, return the plan for this run.",
].join("\n");

export const PLAN_OUTPUT_INSTRUCTION =
  `Finish with the structured result: \`implementationPlan\` (what to change and where, in order), \`verificationPlan\` (in the future tense; it covers every acceptance criterion and every definition of done item by its number, the edge cases you expect, the nearby features to re-check and the evidence each check should produce; ${VERIFICATION_PLAN_CONTENT_INSTRUCTION}), \`context\` (the files and folders the implementer should load first, each as {path, why}; paths relative to the worktree root, inside it), \`contextEmptyReason\` (only when \`context\` is empty: why none is needed) and \`existingPlan\` ({verdict: none, sufficient or insufficient; reason}).`;

/** Heading of the task's existing plan in the plan prompt. */
export const PLAN_EXISTING_HEADING = "## Existing implementation plan";
export const PLAN_EXISTING_NOTE =
  "Sections headed \"Previous run N\" were written by earlier factory runs of this task; the rest was written by people. Judge whether this plan is enough for this run, and say why in `existingPlan`.";
export const PLAN_NO_EXISTING_NOTE = "The task has no implementation plan yet; use the verdict `none`.";

/** A plan the operator sent back: the version that was read, its text and the operator's comment on it. */
export interface PlanRevision {
  version: number;
  comment: string;
  implementationPlan: string;
  verificationPlan: string;
}

/** Headings of the earlier plan version in a revision prompt. */
export const PLAN_REVISION_PREVIOUS_HEADING = "## Your previous plan";

/**
 * The plan prompt: the task as the implementer will see it, its existing plan with earlier factory runs labelled,
 * and what to return. A revision adds the version the operator sent back and the comment on it.
 */
export function buildPlanPrompt(task: TaskDetail, resumeNote?: string, revision?: PlanRevision): string {
  const lines = [`Plan ${task.id}: ${task.title}`, "", PLAN_JOBS_INSTRUCTION, ""];
  if (task.description) lines.push("## Description", task.description, "");
  const criteria = numberItems("ac", task.acceptanceCriteria);
  if (criteria.length) lines.push("## Acceptance criteria", ...criteria.map((c) => `${c.number}. ${c.text}`), "");
  const dod = numberItems("dod", task.definitionOfDone);
  if (dod.length) lines.push("## Definition of done", ...dod.map((c) => `${c.number}. ${c.text}`), "");
  const existing = task.implementationPlan?.trim();
  if (existing) lines.push(PLAN_EXISTING_HEADING, labelPreviousRunPlans(existing), "", PLAN_EXISTING_NOTE, "");
  else lines.push(PLAN_NO_EXISTING_NOTE, "");
  const references = (task.references ?? []).filter((r) => r.length > 0);
  if (references.length) lines.push("## References", ...references.map((r) => `- ${r}`), "");
  if (revision) {
    lines.push(
      PLAN_REVISION_PREVIOUS_HEADING,
      "### Implementation plan",
      revision.implementationPlan,
      "",
      "### Verification plan",
      revision.verificationPlan,
      "",
      planRevisionNote(revision.version, revision.comment),
      "",
    );
  }
  lines.push(
    "Factory owns task status and notes: do not edit task files or run `backlog` commands.",
    ASK_OPERATOR_INSTRUCTION,
    "",
    PLAN_OUTPUT_INSTRUCTION,
  );
  if (resumeNote) lines.push("", resumeNote);
  return lines.join("\n");
}
