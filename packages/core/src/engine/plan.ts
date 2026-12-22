import { createHash } from "node:crypto";
import { realpath } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { labelPreviousRunPlans } from "../backlog/plan.js";
import type { TaskDetail } from "../backlog/schemas.js";
import { EVIDENCE_DIR, PLAN_VERDICT, RUNS_DIR, VERIFICATION_SKILL_DIR, planRevisionNote } from "./constants.js";
import { ASK_OPERATOR_INSTRUCTION, liveCheckSpendInstruction } from "./prompt.js";
import { numberItems, type NumberedItem } from "./task-items.js";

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
  .describe("Path of a file or folder, relative to the worktree root; or an absolute path inside a run evidence folder under the factory home");

/** Why a context path was left out of the plan's context. */
export const CONTEXT_REJECTED = {
  empty: "empty path",
  absolute: "absolute path outside the worktree and the run evidence folders",
  home: "starts with ~",
  escapes: "leaves the worktree through ..",
  other: "not a path inside the worktree",
} as const;

/** A context path the plan named that factory left out, with the reason. */
export interface RejectedContextPath {
  path: string;
  reason: string;
}

const RUN_ID_SEGMENT_PATTERN = /^\d+$/;

/**
 * True when the path is absolute, has no `..` segment in its text and, once normalized, lies inside
 * `<factoryHome>/runs/<run id>/evidence`. Implement and verify run with bypassPermissions and a guard
 * that blocks only writes, so they can read such a path. A symlink inside the folder is checked by missingContextPaths.
 */
export function isEvidenceContextPath(candidate: string, factoryHome: string): boolean {
  if (candidate.includes(NUL) || candidate.includes(BACKSLASH) || !path.posix.isAbsolute(candidate)) return false;
  if (candidate.split("/").includes(PARENT_SEGMENT)) return false;
  return evidenceFolderOf(candidate, factoryHome) !== undefined;
}

/** The evidence folder (`<home>/runs/<id>/evidence`) a normalized absolute path lies in, or undefined. */
function evidenceFolderOf(candidate: string, factoryHome: string): string | undefined {
  const runsRoot = path.posix.normalize(path.join(factoryHome, RUNS_DIR));
  const normalized = path.posix.normalize(candidate);
  if (!normalized.startsWith(`${runsRoot}/`)) return undefined;
  const [runId, folder] = normalized.slice(runsRoot.length + 1).split("/");
  if (runId === undefined || folder !== EVIDENCE_DIR || !RUN_ID_SEGMENT_PATTERN.test(runId)) return undefined;
  return `${runsRoot}/${runId}/${EVIDENCE_DIR}`;
}

/** The reason a path that is neither worktree-relative nor an evidence path is left out. */
export function contextRejectionReason(candidate: string): string {
  if (candidate.trim().length === 0) return CONTEXT_REJECTED.empty;
  if (candidate === "~" || candidate.startsWith("~/")) return CONTEXT_REJECTED.home;
  if (path.posix.isAbsolute(candidate) || WINDOWS_DRIVE_PATTERN.test(candidate)) return CONTEXT_REJECTED.absolute;
  const normalized = path.posix.normalize(candidate);
  if (normalized === PARENT_SEGMENT || normalized.startsWith(`${PARENT_SEGMENT}/`)) return CONTEXT_REJECTED.escapes;
  return CONTEXT_REJECTED.other;
}

/** Splits context entries into those usable as context and those left out, each rejected one with its reason. Order is kept. */
export function splitContextEntries<T extends { path: string }>(
  entries: readonly T[],
  factoryHome: string,
): { valid: T[]; rejected: RejectedContextPath[] } {
  const valid: T[] = [];
  const rejected: RejectedContextPath[] = [];
  for (const entry of entries) {
    if (isWorktreeRelativePath(entry.path) || isEvidenceContextPath(entry.path, factoryHome)) valid.push(entry);
    else rejected.push({ path: entry.path, reason: contextRejectionReason(entry.path) });
  }
  return { valid, rejected };
}

/** Methods a verification plan may name for a requirement, from strongest to weakest evidence of user-visible behavior. */
export const VERIFICATION_METHODS = ["observed", "test", "read"] as const;
export type VerificationMethod = (typeof VERIFICATION_METHODS)[number];

/** Headings the verification plan uses for its scenario list and its per-requirement methods. */
export const VERIFICATION_SCENARIOS_HEADING = "Scenarios";
export const VERIFICATION_METHODS_HEADING = "Expected methods";

/**
 * What the plan result must contain beyond the verification markdown. The scenarios feed the shoulds and the
 * evidence page's walkthrough and the methods set the coverage colors, so the operator approves both before coding.
 */
export const VERIFICATION_PLAN_CONTENT_INSTRUCTION = [
  `Do not list the scenarios or the expected methods in the \`verificationPlan\` markdown; return them in the \`scenarios\` and \`expectedMethods\` fields, which factory shows to the operator and appends to the plan text.`,
  `\`scenarios\`: the user scenarios the change affects (an empty list when the change has no user-facing flow), each user flow including error cases and empty cases as its own entry: \`name\` (unique), \`spec\` (one line) and \`steps\` (one string per step, in order; each step is checked and reported on its own, so give every edge case its own step). The "user" is whoever meets the change (for a prompt change, the agent that receives the prompt).`,
  `\`expectedMethods\`: one entry for every acceptance criterion and every definition of done item, as {kind: ac or dod, number, method}, numbering acceptance criteria as they will be after your \`criteriaChanges\` (the numbers used in the verification plan), where method is one of ${VERIFICATION_METHODS.join(", ")} (observed: watched in the real app; test: an automated test assertion; read: code or diff reading).`,
].join(" ");

/** One user scenario of the verification plan: its steps are the shoulds that verify answers one by one. */
export const planScenarioSchema = z.object({
  name: z.string().min(1).describe("The scenario's name, unique within the plan"),
  spec: z.string().min(1).describe("One line saying what the scenario shows"),
  steps: z.array(z.string().min(1)).min(1).describe("The scenario's steps, in order, each checked and reported on its own"),
});
export type PlanScenario = z.infer<typeof planScenarioSchema>;

/** The method the plan expects to check one acceptance criterion or definition of done item. */
export const expectedMethodSchema = z.object({
  kind: z.enum(["ac", "dod"]).describe("ac for an acceptance criterion, dod for a definition of done item"),
  number: z.number().int().min(1).describe("The 1-based number of the item as the criteria are numbered after `criteriaChanges` are applied (definition of done items keep their task numbers)"),
  method: z.enum(VERIFICATION_METHODS),
});
export type ExpectedMethod = z.infer<typeof expectedMethodSchema>;

/** An acceptance criterion the plan proposes to remove: its 1-based number and its current text, so factory can refuse to remove a different one. */
const criterionRemovalSchema = z.object({
  number: z.number().int().min(1).describe("The 1-based number of the existing criterion, as listed in the task"),
  text: z.string().min(1).describe("The criterion's current text, exactly as listed"),
});

/** An acceptance criterion the plan proposes to reword in place: its number, its current text and the new text. */
const criterionAmendmentSchema = criterionRemovalSchema.extend({
  newText: z.string().min(1).describe("The criterion's new wording, a single line that can be checked"),
});

/** Acceptance criteria changes a plan proposes; factory applies them to the task when the operator approves the plan. */
export const criteriaChangesSchema = z.object({
  remove: z.array(criterionRemovalSchema).default([]).describe("Existing criteria to remove"),
  amend: z.array(criterionAmendmentSchema).default([]).describe("Existing criteria to reword in place, keeping their position"),
  add: z.array(z.string().min(1)).default([]).describe("New criteria, each a single line of text that can be checked"),
});
export type CriteriaChanges = z.infer<typeof criteriaChangesSchema>;

/** The structured result of a plan session. */
export const planOutputSchema = z
  .object({
    specSummary: z.string().trim().min(1).describe("Short operator-facing behavior, assumptions and observable verification. No implementation details."),
    implementationPlan: z.string().min(1).describe("The implementation plan for this run, as markdown: what to change and where, in order"),
    verificationPlan: z
      .string()
      .min(1)
      .describe(
        `This run's verification plan as markdown, in the future tense. It covers every acceptance criterion and every definition of done item by number, the edge cases, the nearby features to re-check and the evidence each check should produce. ${VERIFICATION_PLAN_CONTENT_INSTRUCTION} Use headings of level 3 or deeper inside it`,
      ),
    scenarios: z
      .array(planScenarioSchema)
      .refine((list) => new Set(list.map((sc) => sc.name.trim())).size === list.length, { message: "scenario names must be unique" })
      .describe("The user scenarios with their one-line specs and steps; empty when the change has no user-facing flow"),
    expectedMethods: z.array(expectedMethodSchema).describe("The expected method for each acceptance criterion and definition of done item"),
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
    criteriaChanges: criteriaChangesSchema
      .optional()
      .describe("Proposed changes to the task's acceptance criteria; leave it out when the existing criteria are fine. The operator approves them together with the plan"),
  })
  .refine((plan) => plan.context.length > 0 || (plan.contextEmptyReason ?? "").trim().length > 0, {
    message: "an empty context list needs `contextEmptyReason`",
    path: ["contextEmptyReason"],
  });
export type PlanOutput = z.infer<typeof planOutputSchema>;

/** What a proposal to change the acceptance criteria comes to once checked against the task's current criteria. */
export interface ResolvedCriteriaChanges {
  /** Removals whose number and text match a current criterion. */
  remove: { number: number; text: string }[];
  /** Amendments whose number and current text match a current criterion and whose new text differs. */
  amend: { number: number; text: string; newText: string }[];
  /** Additions that are not empty and not already a criterion or repeated. */
  add: string[];
  /** Removals and amendments that cannot be applied to the current criteria, each with the reason. */
  rejected: RejectedCriterionChange[];
}

/** A proposed removal or amendment that was left out, with why; `newText` is set for an amendment. */
export interface RejectedCriterionChange {
  number: number;
  text: string;
  newText?: string;
  reason: string;
}

const rejectedCriterionSchema = z.object({ number: z.number(), text: z.string(), newText: z.string().optional(), reason: z.string() });

export const CRITERION_REJECTED = {
  outOfRange: "no criterion has this number",
  textDiffers: "the criterion with this number has different text",
  repeated: "the criterion with this number is already removed or amended by another change",
} as const;

/**
 * Checks a proposal against the task's current criteria. A removal is kept only when the criterion with that number
 * has the same text (ignoring surrounding space); an addition is dropped when a current criterion or an earlier
 * addition has the same text. Order is kept.
 */
export function resolveCriteriaChanges(changes: CriteriaChanges | undefined, current: readonly NumberedItem[]): ResolvedCriteriaChanges {
  const result: ResolvedCriteriaChanges = { remove: [], amend: [], add: [], rejected: [] };
  if (!changes) return result;
  const taken = new Set<number>();
  const removed = new Set<number>();
  const check = (r: { number: number; text: string; newText?: string }): NumberedItem | undefined => {
    const match = current.find((c) => c.number === r.number);
    const reason = !match
      ? CRITERION_REJECTED.outOfRange
      : match.text.trim() !== r.text.trim()
        ? CRITERION_REJECTED.textDiffers
        : taken.has(r.number)
          ? CRITERION_REJECTED.repeated
          : undefined;
    if (reason !== undefined) {
      result.rejected.push({ number: r.number, text: r.text, ...(r.newText !== undefined ? { newText: r.newText } : {}), reason });
      return undefined;
    }
    taken.add(r.number);
    return match;
  };
  for (const r of changes.remove) {
    const match = check(r);
    if (!match) continue;
    removed.add(r.number);
    result.remove.push({ number: r.number, text: match.text });
  }
  const amended = new Map<number, string>();
  for (const a of changes.amend) {
    const match = check(a);
    if (!match) continue;
    const newText = a.newText.trim();
    if (newText.length === 0 || newText === match.text.trim()) continue;
    amended.set(a.number, newText);
    result.amend.push({ number: a.number, text: match.text, newText });
  }
  const kept = new Set(current.filter((c) => !removed.has(c.number)).map((c) => amended.get(c.number) ?? c.text.trim()));
  for (const text of changes.add) {
    const trimmed = text.trim();
    if (trimmed.length === 0 || kept.has(trimmed)) continue;
    kept.add(trimmed);
    result.add.push(trimmed);
  }
  return result;
}

/** What factory stores on the plan step: the agent's output plus the context paths that are not usable and the ones left out. */
export type PlanStepOutput = Omit<PlanOutput, "specSummary" | "scenarios" | "expectedMethods"> & {
  scenarios: PlanScenario[];
  expectedMethods: ExpectedMethod[];
  specSummary?: string;
  planAnswers?: { question: string; reply: string }[];
  missingContext: string[];
  rejectedContext: RejectedContextPath[];
  taskDigest?: string;
  criteriaRejected?: RejectedCriterionChange[];
};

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

/** Headings of the rendered scenario and method lists in the plan text. */
const PLAN_SCENARIOS_HEADING = `### ${VERIFICATION_SCENARIOS_HEADING}`;
const PLAN_METHODS_HEADING = `### ${VERIFICATION_METHODS_HEADING}`;
const EXPECTED_METHOD_LABEL = { ac: "AC", dod: "DoD" } as const;

/** The scenarios as markdown: a numbered entry per scenario with its one-line spec and numbered steps. */
export function scenarioLines(scenarios: readonly PlanScenario[]): string[] {
  return scenarios.flatMap((sc, i) => [
    `${i + 1}. ${sc.name}`,
    `   - One-line spec: ${sc.spec}`,
    "   - Steps:",
    ...sc.steps.map((step, j) => `     ${j + 1}. ${step}`),
  ]);
}

/** The expected methods as markdown, one line per criterion or definition of done item. */
export function expectedMethodLines(methods: readonly ExpectedMethod[]): string[] {
  return methods.map((m) => `- ${EXPECTED_METHOD_LABEL[m.kind]} ${m.number}: ${m.method}`);
}

/**
 * The verification plan as text for the operator and the later prompts: the stored markdown plus the Scenarios and
 * Expected methods sections rendered from the lists. A plan stored before the lists existed comes back unchanged.
 */
export function verificationPlanMarkdown(plan: { verificationPlan: string; scenarios?: readonly PlanScenario[]; expectedMethods?: readonly ExpectedMethod[] }): string {
  const parts = [plan.verificationPlan.trim()];
  if (plan.scenarios && plan.scenarios.length > 0) parts.push(PLAN_SCENARIOS_HEADING, scenarioLines(plan.scenarios).join("\n"));
  if (plan.expectedMethods && plan.expectedMethods.length > 0) parts.push(PLAN_METHODS_HEADING, expectedMethodLines(plan.expectedMethods).join("\n"));
  return parts.join("\n\n");
}

/** What `checkExpectedMethods` found wrong with a plan's expected methods. */
export interface ExpectedMethodsCheck {
  /** The methods that name an item the task will have, first one per item. */
  kept: ExpectedMethod[];
  /** Methods dropped because their number is out of range or the item already has one, each with the reason. */
  dropped: { method: ExpectedMethod; reason: string }[];
  /** Items the task will have that no method names, as "AC 3" or "DoD 1". */
  missing: string[];
}

/**
 * Checks the expected methods against the number of acceptance criteria (after the plan's changes) and definition of
 * done items the task will have: numbers out of range and repeated items are dropped, items without a method are listed.
 */
export function checkExpectedMethods(methods: readonly ExpectedMethod[], counts: { ac: number; dod: number }): ExpectedMethodsCheck {
  const kept: ExpectedMethod[] = [];
  const dropped: ExpectedMethodsCheck["dropped"] = [];
  const seen = new Set<string>();
  for (const m of methods) {
    const key = `${m.kind}:${m.number}`;
    if (m.number > counts[m.kind]) dropped.push({ method: m, reason: "no such item" });
    else if (seen.has(key)) dropped.push({ method: m, reason: "the item already has a method" });
    else {
      seen.add(key);
      kept.push(m);
    }
  }
  const missing = (["ac", "dod"] as const).flatMap((kind) =>
    Array.from({ length: counts[kind] }, (_, i) => i + 1)
      .filter((n) => !seen.has(`${kind}:${n}`))
      .map((n) => `${EXPECTED_METHOD_LABEL[kind]} ${n}`),
  );
  return { kept, dropped, missing };
}

/** The stored form read back from the store; it trusts what factory itself wrote. */
export const planStepOutputSchema = z.object({
  specSummary: z.string().optional(),
  planAnswers: z.array(z.object({ question: z.string(), reply: z.string() })).optional(),
  implementationPlan: z.string(),
  verificationPlan: z.string(),
  /** Plans stored before the scenario and method lists existed have neither; their markdown holds both. */
  scenarios: z.array(planScenarioSchema).default([]),
  expectedMethods: z.array(expectedMethodSchema).default([]),
  context: z.array(z.object({ path: z.string(), why: z.string() })),
  contextEmptyReason: z.string().optional(),
  existingPlan: z.object({ verdict: z.enum([PLAN_VERDICT.none, PLAN_VERDICT.sufficient, PLAN_VERDICT.insufficient]), reason: z.string() }),
  missingContext: z.array(z.string()),
  rejectedContext: z.array(z.object({ path: z.string(), reason: z.string() })).default([]),
  taskDigest: z.string().optional(),
  criteriaChanges: criteriaChangesSchema.optional(),
  /** Proposed removals and amendments factory left out because they did not match the task's criteria when the plan was made. */
  criteriaRejected: z.array(rejectedCriterionSchema).default([]),
});

/**
 * The context paths that are not usable: not present, or resolving (through a symlink) to somewhere outside
 * the worktree. An absolute evidence path is checked against the real evidence folder it names instead.
 * Order and duplicates follow the input.
 */
export async function missingContextPaths(worktreePath: string, paths: readonly string[], factoryHome: string): Promise<string[]> {
  const root = await realpath(worktreePath);
  const missing: string[] = [];
  for (const rel of paths) {
    let inside = false;
    try {
      if (isEvidenceContextPath(rel, factoryHome)) {
        const folder = await realpath(evidenceFolderOf(rel, factoryHome)!);
        inside = isInsideOrSame(folder, await realpath(rel));
      } else {
        inside = isInsideOrSame(root, await realpath(path.join(root, rel)));
      }
    } catch {
      inside = false;
    }
    if (!inside) missing.push(rel);
  }
  return missing;
}

function isInsideOrSame(root: string, real: string): boolean {
  return real === root || real.startsWith(`${root}${path.sep}`);
}

export const PLAN_JOBS_INSTRUCTION = [
  "You are the plan step. You work in a git worktree of the project and have read-only tools: you cannot change files, and nothing you write is saved except your structured result. The operator reads your plan and approves it before anyone writes code.",
  "Before proposing behavior, trace each entry point (web, CLI, API and manual moves), callers, stored state, tests and prerequisites in this checkout. Look for another path the task omits. Check whether dependencies are actually present. Explain the relevant findings in the technical handoff.",
  "Resolve what the code settles yourself. For a consequential ambiguity that Implement would otherwise ask about, use ask_operator now, before returning a plan. Name the paths you found, the options and consequences, and your recommendation. Stop for the answer. Never treat a recommendation as consent.",
  "Scope check before you finish: compare the entry points named by the task with the ones found in code. If changing a shared handler would also change a user-visible path the task never mentions, and neither tests, docs nor a previous answer settle that path, you MUST call ask_operator and stop. Do not expand scope by default, even if consistency seems obvious. Recommend one option and explain the alternative. Do not ask about internal callers with identical observable behavior.",
  "Honor prior replies unless the operator supersedes them. Carry the decision into implementationPlan, verificationPlan and any necessary criteriaChanges. Do not ask it again. If a revision materially changes the choice, ask again.",
  "In specSummary, lead with proposed observable behavior and scope, label correctable assumptions, then briefly say what will be checked. If clear, say Spec is sufficient. No open decisions. Do not repeat the task, list files or include empty sections.",
  "Read the task and the repo. Judge whether the task's existing implementation plan (if it has one) is enough for this run as it stands, and say why. Either way, return the plan for this run.",
].join("\n");

/** Points the planner at the repo's verification skills and asks it to prefer a check in the running app. */
export const PLAN_PROOF_INSTRUCTION = [
  `Before you write the verification plan, read the repo's verification skills (each SKILL.md under ${VERIFICATION_SKILL_DIR} and the files it points to), CLAUDE.md and AGENTS.md, so you know which ways of exercising the running app the repo supports.`,
  "Strongly prefer at least one check that exercises the change in the running app the way a user reaches it, and that produces a screenshot, a CLI transcript or an HTTP response. This applies even when the diff has no UI change: drive the step or feature the change affects. Name the skill or recipe each such check uses.",
  "If you plan no check in the running app, say why in the verification plan, so the operator can disagree when they approve it.",
].join("\n");

/** Asks the planner to add or amend acceptance criteria; the changes reach the task only when the operator approves the plan. */
export const PLAN_CRITERIA_INSTRUCTION = [
  "Acceptance criteria: the later steps (implement, verify, review) work from the task's acceptance criteria. If the task has none, or they are vague, untestable, duplicated or contradict the description, propose changes in `criteriaChanges`: `add` lists new criteria (single lines that can be checked), `remove` lists existing ones to drop by number and exact current text, and `amend` rewords an existing one in place by number, exact current text and `newText`; an amended criterion keeps its position.",
  "Keep criteria that are already good, and add only what the work needs. If the existing criteria are fine, leave `criteriaChanges` out. Factory applies the changes to the task only when the operator approves the plan, so do not run `backlog` commands for this.",
  "Number the criteria in the verification plan as they will be after your changes: the kept and amended ones in their current order (removed ones leave a gap that closes up), then the added ones; mark which are new or amended. Changes whose number or text do not match the task are left out and shown to the operator, so copy numbers and texts exactly.",
].join("\n");

/** Added to the plan prompt when the task has no acceptance criteria: proposing some is required, not optional. */
export const PLAN_NO_CRITERIA_INSTRUCTION =
  "This task has no acceptance criteria, and the later steps cannot check the work without them. You must return `criteriaChanges` with `add` listing at least one criterion, written from the description: each a single line that can be checked by a test or by watching the running app, covering what the description asks for and its edge cases. A result without them is incomplete. Number them in the verification plan from 1, in the order you list them, and mark them new.";

export const PLAN_OUTPUT_INSTRUCTION =
  `Finish with the structured result: specSummary (operator-facing review), \`implementationPlan\` (what to change and where, in order), \`verificationPlan\` (in the future tense; it covers every acceptance criterion and every definition of done item by its number, the edge cases you expect, the nearby features to re-check and the evidence each check should produce), \`scenarios\` and \`expectedMethods\` (${VERIFICATION_PLAN_CONTENT_INSTRUCTION}), \`context\` (the files and folders the implementer should load first, each as {path, why}; paths relative to the worktree root and inside it; an absolute path is accepted only inside a run evidence folder, \`<factory home>/runs/<run id>/evidence/...\`; any other path is dropped and shown to the operator), \`contextEmptyReason\` (only when \`context\` is empty: why none is needed), \`existingPlan\` ({verdict: none, sufficient or insufficient; reason}) and \`criteriaChanges\` (required when the task has no acceptance criteria; otherwise only when they need changing) ({remove: [{number, text}], amend: [{number, text, newText}], add: [text]}).`;

/** Heading of the task's existing plan in the plan prompt. */
export const PLAN_EXISTING_HEADING = "## Existing implementation plan";
export const PLAN_EXISTING_NOTE =
  "Sections headed \"Previous run N\" were written by earlier factory runs of this task; the rest was written by people. Judge whether this plan is enough for this run, and say why in `existingPlan`.";
export const PLAN_NO_EXISTING_NOTE = "The task has no implementation plan yet; use the verdict `none`.";

/** A plan the operator sent back: the version that was read, its text and the operator's comment on it. */
export interface PlanRevision {
  version: number;
  comment: string;
  specSummary?: string;
  planAnswers?: { question: string; reply: string }[];
  implementationPlan: string;
  verificationPlan: string;
  criteriaChanges?: CriteriaChanges;
}

/** Heading of the criteria changes in the earlier plan version of a revision prompt. */
export const PLAN_REVISION_CRITERIA_HEADING = "### Proposed acceptance criteria changes";

/** The proposal as prompt lines. */
function criteriaChangeLines(changes: CriteriaChanges): string[] {
  return [
    ...changes.remove.map((r) => `- remove ${r.number}. ${r.text}`),
    ...changes.amend.map((a) => `- amend ${a.number}. ${a.text} -> ${a.newText}`),
    ...changes.add.map((a) => `- add: ${a}`),
  ];
}

/** Headings of the earlier plan version in a revision prompt. */
export const PLAN_REVISION_PREVIOUS_HEADING = "## Your previous plan";

/**
 * The plan prompt: the task as the implementer will see it, its existing plan with earlier factory runs labelled,
 * and what to return. A revision adds the version the operator sent back and the comment on it.
 */
export function buildPlanPrompt(task: TaskDetail, liveCheckUsd: number, resumeNote?: string, revision?: PlanRevision): string {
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
      ...(revision.specSummary ? [revision.specSummary] : []),
      ...(revision.planAnswers ?? []).map(a => "Previous question: " + a.question + "\nOperator reply: " + a.reply),
      "### Implementation plan",
      revision.implementationPlan,
      "",
      "### Verification plan",
      revision.verificationPlan,
      "",
      ...(revision.criteriaChanges && (revision.criteriaChanges.remove.length > 0 || revision.criteriaChanges.amend.length > 0 || revision.criteriaChanges.add.length > 0)
        ? [PLAN_REVISION_CRITERIA_HEADING, ...criteriaChangeLines(revision.criteriaChanges), ""]
        : []),
      planRevisionNote(revision.version, revision.comment),
      "",
    );
  }
  lines.push(
    "Factory owns task status and notes: do not edit task files or run `backlog` commands.",
    ASK_OPERATOR_INSTRUCTION,
    "",
    PLAN_CRITERIA_INSTRUCTION,
    ...(criteria.length === 0 ? [PLAN_NO_CRITERIA_INSTRUCTION] : []),
    "",
    PLAN_PROOF_INSTRUCTION,
    "",
    liveCheckSpendInstruction(liveCheckUsd, "plan"),
    "",
    PLAN_OUTPUT_INSTRUCTION,
  );
  if (resumeNote) lines.push("", resumeNote);
  return lines.join("\n");
}
