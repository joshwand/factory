import type { BaseComparison } from "./base-tests.js";
import {
  DECISION_DOT,
  DECISION_SEVERITIES,
  EMPTY_LOG_NOTE,
  FAILURE_STATUS,
  MAIN_FLOW_SCENARIO_INDEX,
  NEXT_NOBODY,
  NO_PROOF_NOTE,
  PAGE_DOT_SEPARATOR,
  PROOF_QUOTE_MAX_CHARS,
  REQUIREMENT_NAME_MAX_CHARS,
  SCORECARD_CELLS,
  SCORECARD_CLEAN_TEXT,
  SCORECARD_DECISIONS_CELL,
  SCORECARD_NO_DECISIONS_TEXT,
  SCORECARD_TITLE_MAX_CHARS,
  STATEMENT_NEXT,
  VERIFY_STATUS,
  CLAIMS_MET,
  METHOD_STRENGTH,
  type DecisionSeverity,
  type ScorecardCell,
  type VerifyStatus,
} from "./constants.js";
import { NOT_ASKED_FOR, PROBLEM_GROUPS, type ProblemGroup, type ReviewDecision, type StoredReviewProblem } from "./review.js";
import type { StatementNext } from "../store/store.js";
import type { ProofRejected } from "./constants.js";
import type { VerificationMethod } from "./plan.js";
import type { VerifyReport } from "./verify-report.js";

/** One item on the page's Problems list. The page never says which step raised it. */
export interface PageProblem {
  severity: DecisionSeverity;
  group: ProblemGroup;
  title: string;
  /** Each requirement as an id and short name; empty for a defect the spec did not anticipate. */
  requirements: string[];
  expected: string;
  actual: string;
  comments: string[];
  proposedFix: string;
  scorecardCell: ScorecardCell;
  /** What to check after merge, and when or where, when the requirement cannot be checked before. */
  afterMerge?: string;
  /** The statement ids this problem stands for, more than one when problems were folded together; empty or absent for a page built from reports. */
  ids?: string[];
  /** The statement ids this problem replaces, when it is the newer version of an earlier problem. */
  replaces?: string[];
  /** The round the problem was raised in, set on a problem carried over from an earlier round that is still open. */
  raisedInRound?: number;
  /** Who has to act on it, when the source says; the page lists the ones for the operator first. */
  next?: StatementNext | null;
}

/** A report entry that may carry the id of the statement it was read from. */
type WithId<T> = T & { id?: string };

/** A choice the agent made, from either report. */
export interface PageDecision {
  severity: DecisionSeverity;
  text: string;
  requirement: string;
  context: string;
  /** The statement ids of the choice, more than one when the same choice came from both steps; empty or absent for a page built from reports. */
  ids?: string[];
  /** The statement ids this choice replaces. */
  replaces?: string[];
  /** The round the choice was raised in, set on a choice carried over from an earlier round that is still open. */
  raisedInRound?: number;
}

/** The stored result of one requirement or check, as the page reads it. */
export interface PageResult {
  kind: "ac" | "dod" | "check";
  number: number | null;
  name: string | null;
  text: string;
  result: "pass" | "fail";
  artifacts: string[];
  note: string;
  /** The statement id the page shows for this requirement: its should, or for a check the verdict. */
  id?: string;
  /** Why factory rejected a claimed pass, when it did. */
  proofRejected?: ProofRejected | null;
  /** The diff hunks factory accepted as proof. */
  hunksAccepted?: string[];
}

/** A walkthrough scenario after factory checked its frames. */
export interface PageScenario {
  scenario: string;
  steps: readonly { frame?: string; notObserved?: string }[];
}

export interface PageInput {
  report: VerifyReport | undefined;
  verify: VerifyStatus;
  review: { problems: readonly WithId<StoredReviewProblem>[]; decisions: readonly WithId<ReviewDecision>[] } | undefined;
  results: readonly PageResult[];
  walkthrough: readonly PageScenario[];
  baseComparison: BaseComparison | undefined;
  /** The method the approved plan expected for each numbered item, keyed "AC 3" or "DoD 1"; absent when the plan named none. */
  plannedMethods?: Readonly<Record<string, VerificationMethod>>;
  /** The shoulds the round shows as replaced or withdrawn, because the round is the one the change was written in. */
  shouldChanges?: readonly ShouldChange[];
}

/** A should shown as replaced or withdrawn in the round of the change. */
export interface ShouldChange {
  id: string;
  label: string;
  status: string;
  replacedBy: readonly string[];
}

const KIND_LABEL = { ac: "AC", dod: "DoD" } as const;
const ID_PATTERN = /^\s*(ac|acceptance criterion|criterion|dod|definition of done(?: item)?s?)\s*#?\s*(\d+)/i;
const STANDING_RULE_PATTERN = /^\s*(claude|agents)\.md\b/i;
const NON_WORD = /[^\p{L}\p{N}]+/gu;
const LINE_BREAKS = /\r?\n|\r/g;
const TEST_RERUN_LABEL = "Full test rerun";

const severityRank = (s: DecisionSeverity): number => DECISION_SEVERITIES.indexOf(s);
/** The more serious of two severities (red, then yellow, then green). */
export const worse = (a: DecisionSeverity, b: DecisionSeverity): DecisionSeverity => (severityRank(a) <= severityRank(b) ? a : b);
const moreSeriousGroup = (a: ProblemGroup, b: ProblemGroup): ProblemGroup => (PROBLEM_GROUPS.indexOf(a) <= PROBLEM_GROUPS.indexOf(b) ? a : b);

const normalize = (text: string): string => text.toLowerCase().replace(NON_WORD, " ").trim();
const clip = (text: string, max: number): string => {
  const flat = text.trim().replace(LINE_BREAKS, " ");
  return flat.length > max ? `${flat.slice(0, max)}...` : flat;
};

/** The proof excerpt as one quoted line, cut to a length a table cell can carry. */
export const quoteProof = (proof: string): string => clip(proof, PROOF_QUOTE_MAX_CHARS);

const ID_LIST_PATTERN = /^\s*(ac|acceptance criterion|criterion|dod|definition of done(?: item)?s?)\s*#?\s*(\d+(?:\s*(?:,|&|and)\s*\d+)*)/i;
const ID_NUMBER = /\d+/g;

/**
 * What identifies a requirement across the reports: "AC 5" or "DoD 1" for a numbered item (a name such as
 * "DoD 1 and 2" gives one key per number), otherwise the whole text, normalized, so that two requirements with
 * the same prefix stay apart.
 */
export function requirementKeys(text: string): string[] {
  const id = ID_LIST_PATTERN.exec(text);
  if (id) {
    const prefix = /^(ac|acceptance|criterion)/i.test(id[1]!) ? "AC" : "DoD";
    return (id[2]!.match(ID_NUMBER) ?? []).map((n) => `${prefix} ${Number(n)}`);
  }
  return [normalize(text)];
}
/** The first key of a requirement, for a text that names one. */
export const requirementKey = (text: string): string => requirementKeys(text)[0] ?? "";

export const resultId = (r: PageResult): string => (r.kind === "check" ? `check "${r.name}"` : `${KIND_LABEL[r.kind]} ${r.number}`);
/** The requirement as the page names it: id and short name. */
export const resultLabel = (r: PageResult): string => (r.kind === "check" ? (r.name ?? "check") : `${resultId(r)}: ${clip(r.text, REQUIREMENT_NAME_MAX_CHARS)}`);
const resultKey = (r: PageResult): string => (r.kind === "check" ? requirementKey(r.name ?? "") : `${KIND_LABEL[r.kind]} ${r.number}`);

type Entry = Omit<VerifyReport["criteria"][number], "kind" | "number">;

function entryFor(report: VerifyReport | undefined, r: PageResult): Entry | undefined {
  if (!report) return undefined;
  return r.kind === "check" ? report.checks.find((c) => c.name === r.name) : report.criteria.find((c) => c.kind === r.kind && c.number === r.number);
}

/** The method the plan expected for a numbered item; a check has none. */
const plannedFor = (input: PageInput, r: PageResult): VerificationMethod | undefined => (r.kind === "check" ? undefined : input.plannedMethods?.[resultKey(r)]);

/** How one reported result reads on the page: its status words, severity and the problem it raises, if any. */
interface Assessment {
  word: string;
  severity: DecisionSeverity;
  problem?: { group: ProblemGroup; severity: DecisionSeverity; title: string; actual: string; fix: string };
}

function assess(r: PageResult, entry: Entry | undefined, explainedByBase: boolean, planned?: VerificationMethod): Assessment {
  const id = resultId(r);
  const detail = entry?.note.trim() || r.note;
  if (!entry) {
    return { word: "not reported", severity: "yellow", problem: { group: "unobserved or weakly checked", severity: "yellow", title: `No result was reported for ${id}`, actual: detail || "No result was reported.", fix: "Run the check on the send-back and report it." } };
  }
  const failSeverity: DecisionSeverity = "red";
  switch (entry.status) {
    case "fail":
    case "not met":
      if (explainedByBase) return { word: entry.status, severity: "yellow" };
      return { word: entry.status, severity: failSeverity, problem: { group: "wrong or missing", severity: failSeverity, title: entry.status === "fail" ? `${id} failed` : `${id} is not met`, actual: detail, fix: `Make ${id} pass, or record why it cannot.` } };
    case "reason wrong":
      return { word: entry.status, severity: "yellow", problem: { group: "wrong or missing", severity: "yellow", title: `The recorded reason for ${id} is contradicted by the evidence`, actual: detail, fix: "Correct the recorded reason." } };
    case "not reported":
      return { word: entry.status, severity: "yellow", problem: { group: "unobserved or weakly checked", severity: "yellow", title: `${id} was not checked`, actual: detail || "It was not checked.", fix: "Check it on the send-back." } };
    case "flaky":
      return { word: entry.status, severity: "yellow", problem: { group: "unobserved or weakly checked", severity: "yellow", title: `${id} failed, then passed on rerun`, actual: detail, fix: "Find the cause of the flaky result." } };
    case "not applicable":
      return { word: entry.status, severity: "green" };
    default:
      break;
  }
  if (!CLAIMS_MET.includes(entry.status)) return { word: entry.status, severity: "yellow" };
  const weak = (word: string, actual: string, fix: string): Assessment => ({ word, severity: "yellow", problem: { group: "unobserved or weakly checked", severity: "yellow", title: `${id} is only weakly shown`, actual, fix } });
  if (r.note.includes(NO_PROOF_NOTE) || r.note.includes(EMPTY_LOG_NOTE)) {
    return weak("pass, proof not accepted", r.note.includes(EMPTY_LOG_NOTE) ? EMPTY_LOG_NOTE : NO_PROOF_NOTE, "Cite a log or diff hunk that shows the result.");
  }
  if (entry.status === "qualified pass") {
    const limit = entry.qualifier?.trim() || "with a stated limit";
    return weak(`pass, ${limit}`, `Passed, limited: ${limit}.`, "Show it without the limit.");
  }
  if (entry.method === "none") return weak("pass, not shown", "Reported as pass without a method that shows it.", "Show it by a test, by reading the diff or in the real app.");
  if (planned !== undefined && METHOD_STRENGTH[entry.method] < METHOD_STRENGTH[planned]) {
    return weak(`pass, ${entry.method} (plan: ${planned})`, `Passed by ${entry.method}; the plan expected ${planned}.`, `Show it by ${planned}, or record why ${entry.method} is enough.`);
  }
  return { word: "pass", severity: "green" };
}

export const cellFor = (group: ProblemGroup, requirements: readonly string[]): ScorecardCell => {
  if (requirements.some((r) => requirementKeys(r).some((k) => k.startsWith("DoD")) || STANDING_RULE_PATTERN.test(r))) return "Compliance";
  if (group === "wrong or missing") return "Correctness";
  return group === "incomplete" ? "Completeness" : "Verification";
};

const unique = (items: readonly string[]): string[] => [...new Set(items.map((i) => i.trim()).filter((i) => i !== ""))];

/** `base` followed by `extra` when `base` does not already say it. */
const joinNew = (base: string, extra: string): string => {
  const add = extra.trim();
  if (add === "" || base.includes(add)) return base;
  return base.trim() === "" ? add : `${base.trim()} ${add}`;
};

/**
 * Folds `from` into `into`: the worse severity, the more serious group, the requirements of both (one per
 * requirement), `from`'s facts added to what `into` already says and `from`'s fix used only when `into` has none.
 */
export function mergeProblem(into: PageProblem, from: PageProblem): PageProblem {
  const known = new Set(into.requirements.flatMap(requirementKeys));
  const requirements = [...into.requirements, ...from.requirements.filter((r) => !requirementKeys(r).every((k) => known.has(k)) && requirementKeys(r).every((k) => known.add(k)))];
  const afterMerge = joinNew(into.afterMerge ?? "", from.afterMerge ?? "");
  const ids = [...new Set([...(into.ids ?? []), ...(from.ids ?? [])])];
  const replaces = [...new Set([...(into.replaces ?? []), ...(from.replaces ?? [])])];
  const next = into.next === STATEMENT_NEXT.operator || from.next === STATEMENT_NEXT.operator ? STATEMENT_NEXT.operator : into.next !== undefined ? into.next : from.next;
  return {
    severity: worse(into.severity, from.severity),
    group: moreSeriousGroup(into.group, from.group),
    title: into.title,
    requirements,
    expected: into.expected.trim() || from.expected.trim(),
    actual: joinNew(into.actual, from.actual),
    comments: unique([...into.comments, ...from.comments]),
    proposedFix: into.proposedFix.trim() || from.proposedFix.trim(),
    scorecardCell: into.scorecardCell,
    ...(afterMerge ? { afterMerge } : {}),
    ...(ids.length > 0 ? { ids } : {}),
    ...(replaces.length > 0 ? { replaces } : {}),
    ...(next !== undefined ? { next } : {}),
  };
}

const problemKeys = (p: PageProblem): string[] => p.requirements.flatMap(requirementKeys);

/** The problem a wholly unobserved walkthrough scenario raises: red for the main flow, yellow otherwise. */
function scenarioProblem(s: PageScenario, index: number): PageProblem | undefined {
  if (s.steps.length === 0 || s.steps.some((st) => st.frame !== undefined)) return undefined;
  const severity: DecisionSeverity = index === MAIN_FLOW_SCENARIO_INDEX ? "red" : "yellow";
  return {
    severity,
    group: "unobserved or weakly checked",
    title: index === MAIN_FLOW_SCENARIO_INDEX ? "No one observed the main user flow" : `No one observed ${s.scenario}`,
    requirements: [s.scenario],
    expected: "Every step of the scenario captured from the real app.",
    actual: unique(s.steps.map((st) => st.notObserved ?? "")).join(" "),
    comments: [],
    proposedFix: "Check the scenario by hand, or give the repo a way to drive the app.",
    scorecardCell: "Verification",
  };
}

/** The problem for a requirement that can only be checked after merge: yellow, in the group of gaps in the checking. */
export function afterMergeProblem(r: PageResult, afterMerge: string): PageProblem {
  const label = resultLabel(r);
  return {
    severity: "yellow",
    group: "unobserved or weakly checked",
    title: `${resultId(r)} can only be checked after merge`,
    requirements: [label],
    expected: "",
    actual: afterMerge,
    comments: [],
    proposedFix: "Check it after merge, as the Check after merge list says.",
    scorecardCell: cellFor("unobserved or weakly checked", [label]),
    afterMerge,
  };
}

/**
 * The problems for base-comparison failures: tests that fail only on this change are a red bug, tests not
 * compared with base are a yellow gap in the checking.
 */
function baseProblems(base: BaseComparison | undefined, testRunLabel: string): PageProblem[] {
  if (!base) return [];
  const list = (entries: BaseComparison["entries"]): string => `${entries.map((e) => `${e.test} (${e.status})`).join("; ")}.`;
  const fresh = base.entries.filter((e) => e.status === FAILURE_STATUS.new);
  const unchecked = base.entries.filter((e) => e.status === FAILURE_STATUS.notChecked);
  const problems: PageProblem[] = [];
  if (fresh.length > 0) {
    problems.push({
      severity: "red",
      group: "wrong or missing",
      title: "Tests that pass on the base commit fail on this change",
      requirements: [testRunLabel],
      expected: "No test fails that passes on the base commit.",
      actual: `${fresh.length} of ${base.entries.length} failing tests: ${list(fresh)}`,
      comments: [],
      proposedFix: "Fix the change so these tests pass again.",
      scorecardCell: "Correctness",
    });
  }
  if (unchecked.length > 0) {
    problems.push({
      severity: "yellow",
      group: "unobserved or weakly checked",
      title: "The test failures were not compared with base",
      requirements: [testRunLabel],
      expected: "Each failing test marked as already failing on base, or new.",
      actual: `${unchecked.length} of ${base.entries.length} failing tests: ${list(unchecked)}`,
      comments: [],
      proposedFix: "Rerun the failing tests on the base commit.",
      scorecardCell: "Verification",
    });
  }
  return problems;
}

const failedPage = (verify: VerifyStatus): PageProblem => ({
  severity: "red",
  group: "unobserved or weakly checked",
  title: verify === VERIFY_STATUS.invalid ? "The verify report was invalid, so nothing was shown" : "Verification did not report, so nothing was shown",
  requirements: [],
  expected: "A result for every requirement.",
  actual: verify === VERIFY_STATUS.invalid ? "No result was taken from the report." : "No results were reported.",
  comments: [],
  proposedFix: "Run verify again.",
  scorecardCell: "Verification",
});

/**
 * The problems factory derives itself from the verify results, the walkthrough and the base comparison:
 * weak or failed statuses, rejected proof, unobserved scenarios, new and not-compared test failures. They are
 * not merged with the review's problems.
 */
export function deriveProblems(input: PageInput): PageProblem[] {
  const derived: PageProblem[] = [];
  const ran = input.verify === VERIFY_STATUS.ran;
  const testRunCommand = input.report?.testRun?.command;
  const isTestRunResult = (r: PageResult): boolean => r.kind === "check" && testRunCommand !== undefined && (r.name ?? "").includes(testRunCommand);
  const testRunLabel = input.results.find(isTestRunResult)?.name ?? `${TEST_RERUN_LABEL}: ${testRunCommand ?? input.baseComparison?.command ?? ""}`.trim();
  if (!ran) derived.push(failedPage(input.verify));
  for (const r of ran ? input.results : []) {
    const entry = entryFor(input.report, r);
    const assessment = assess(r, entry, isTestRunResult(r) && input.baseComparison !== undefined, plannedFor(input, r));
    const label = resultLabel(r);
    const afterMerge = entry?.checkAfterMerge?.trim();
    let problem: PageProblem | undefined;
    if (assessment.problem) {
      const p = assessment.problem;
      problem = { severity: p.severity, group: p.group, title: p.title, requirements: [label], expected: "", actual: p.actual, comments: [], proposedFix: p.fix, scorecardCell: cellFor(p.group, [label]) };
    }
    if (afterMerge) {
      const later = afterMergeProblem(r, afterMerge);
      problem = problem ? mergeProblem(problem, later) : later;
    }
    if (problem) derived.push(problem);
  }
  input.walkthrough.forEach((s, i) => {
    const p = scenarioProblem(s, i);
    if (p) derived.push({ ...p, scorecardCell: cellFor(p.group, p.requirements) });
  });
  derived.push(...baseProblems(input.baseComparison, testRunLabel));
  return derived;
}

/**
 * The page's problems, merged from the review's problems and what the verify results, walkthrough and base
 * comparison show, most serious first. A verify-derived problem folds into the review problem that names
 * the same requirement, so each issue appears once, in its most serious group. Where verify reported a pass
 * and a review problem finds a bug or a gap on the same requirement, the problem's comments say so.
 */
export function buildProblems(input: PageInput): PageProblem[] {
  return mergeProblems(input, deriveProblems(input));
}

/**
 * The page's problems from the review's problems and a list of problems factory derived, which a page built
 * from statement rows reads from factory's own rows instead of deriving them again. Otherwise as `buildProblems`.
 */
export function mergeProblems(input: PageInput, derived: readonly PageProblem[]): PageProblem[] {
  const review: PageProblem[] = (input.review?.problems ?? []).map((p) => {
    const later = p.checkAfterMerge?.trim() !== undefined && p.checkAfterMerge.trim() !== "";
    return {
    // A requirement that can only be checked after merge is a yellow problem under Unobserved or weakly checked.
    severity: later ? "yellow" : p.severity,
    group: later ? ("unobserved or weakly checked" as const) : p.group,
    title: p.title,
    requirements: [...p.requirements],
    expected: p.expected.trim(),
    actual: p.actual.trim(),
    comments: p.comments.trim() ? [p.comments.trim()] : [],
    proposedFix: p.proposedFix.trim(),
    scorecardCell: cellFor(p.group, p.requirements),
    ...(later ? { afterMerge: p.checkAfterMerge!.trim() } : {}),
    ...(p.id ? { ids: [p.id] } : {}),
    ...(p.replaces?.length ? { replaces: [...p.replaces] } : {}),
    ...(p.next !== undefined ? { next: later ? STATEMENT_NEXT.later : p.next === NEXT_NOBODY ? null : p.next } : {}),
    };
  });
  const ran = input.verify === VERIFY_STATUS.ran;

  const merged = [...review];
  const reviewCount = review.length;
  for (const d of derived) {
    const keys = new Set(problemKeys(d));
    const at = merged.findIndex((m, i) => i < reviewCount && problemKeys(m).some((k) => keys.has(k)));
    if (at >= 0) merged[at] = mergeProblem(merged[at]!, d);
    else merged.push(d);
  }
  if (ran) {
    for (let i = 0; i < reviewCount; i++) {
      const p = merged[i]!;
      if (p.group === "unobserved or weakly checked") continue;
      const claimed = input.results.filter((r) => {
        const e = entryFor(input.report, r);
        return e !== undefined && CLAIMS_MET.includes(e.status) && problemKeys(p).includes(resultKey(r));
      });
      if (claimed.length === 0) continue;
      const names = claimed.map(resultId).join(", ");
      merged[i] = { ...p, comments: unique([...p.comments, `Verify reported pass for ${names}; review found a problem here.`]) };
    }
  }
  const finished = merged.map((p) => ({ ...p, scorecardCell: cellFor(p.group, p.requirements) }));
  return finished
    .map((p, i) => ({ p, i }))
    .sort((a, b) => PROBLEM_GROUPS.indexOf(a.p.group) - PROBLEM_GROUPS.indexOf(b.p.group) || severityRank(a.p.severity) - severityRank(b.p.severity) || a.i - b.i)
    .map(({ p }) => p);
}

/** The problems of the round followed by the open ones carried over from earlier rounds, in the page's group and severity order. */
export function withCarriedProblems(problems: readonly PageProblem[], carried: readonly PageProblem[]): PageProblem[] {
  return [...problems, ...carried]
    .map((p, i) => ({ p, i }))
    .sort((a, b) => PROBLEM_GROUPS.indexOf(a.p.group) - PROBLEM_GROUPS.indexOf(b.p.group) || severityRank(a.p.severity) - severityRank(b.p.severity) || a.i - b.i)
    .map(({ p }) => p);
}

/** The decisions of the round followed by the open choices carried over from earlier rounds, most serious first. */
export function withCarriedDecisions(decisions: readonly PageDecision[], carried: readonly PageDecision[]): PageDecision[] {
  return [...decisions, ...carried].map((d, i) => ({ d, i })).sort((a, b) => severityRank(a.d.severity) - severityRank(b.d.severity) || a.i - b.i).map(({ d }) => d);
}

const NOT_ASKED_NORMALIZED = normalize(NOT_ASKED_FOR);

/** The decisions of both reports as one list, most serious first; a decision with the same text in both appears once. */
export function mergeDecisions(
  report: { decisions: readonly WithId<VerifyReport["decisions"][number]>[] } | undefined,
  review: { decisions: readonly WithId<ReviewDecision>[] } | undefined,
): PageDecision[] {
  const byText = new Map<string, PageDecision>();
  const add = (d: PageDecision): void => {
    const key = normalize(d.text);
    const had = byText.get(key);
    const ids = [...new Set([...(had?.ids ?? []), ...(d.ids ?? [])])];
    const idsPart = ids.length > 0 ? { ids } : {};
    const replaces = [...new Set([...(had?.replaces ?? []), ...(d.replaces ?? [])])];
    const replacesPart = replaces.length > 0 ? { replaces } : {};
    byText.set(key, had ? { severity: worse(had.severity, d.severity), text: had.text, requirement: had.requirement || d.requirement, context: had.context || d.context, ...idsPart, ...replacesPart } : d);
  };
  for (const d of review?.decisions ?? []) {
    add({ severity: d.severity, text: d.text.trim(), requirement: normalize(d.requirement) === NOT_ASKED_NORMALIZED ? "" : d.requirement.trim(), context: d.context.trim(), ...(d.id ? { ids: [d.id] } : {}), ...(d.replaces?.length ? { replaces: [...d.replaces] } : {}) });
  }
  for (const d of report?.decisions ?? []) add({ severity: d.severity, text: d.text.trim(), requirement: d.requirement?.trim() ?? "", context: "", ...(d.id ? { ids: [d.id] } : {}) });
  return [...byText.values()].map((d, i) => ({ d, i })).sort((a, b) => severityRank(a.d.severity) - severityRank(b.d.severity) || a.i - b.i).map(({ d }) => d);
}

/** One scorecard cell: its name and the dot and words it shows. */
export interface ScorecardEntry {
  name: string;
  text: string;
}

/** Cell text for the Agent decisions cell, such as "🟡 2 · 🟢 5". */
export function decisionsCellText(decisions: readonly Pick<PageDecision, "severity">[]): string {
  const counts = DECISION_SEVERITIES.map((s) => ({ s, n: decisions.filter((d) => d.severity === s).length })).filter((c) => c.n > 0);
  if (counts.length === 0) return `${DECISION_DOT.green} ${SCORECARD_NO_DECISIONS_TEXT}`;
  return counts.map((c) => `${DECISION_DOT[c.s]} ${c.n}`).join(PAGE_DOT_SEPARATOR);
}

/**
 * The scorecard's five cells. A cell takes the worst severity of its items, names the first item at that
 * severity and adds ", +N more" when others share it; a cell with no items says what was shown.
 */
export function computeScorecard(problems: readonly PageProblem[], decisions: readonly Pick<PageDecision, "severity">[]): ScorecardEntry[] {
  const cells = SCORECARD_CELLS.map((name): ScorecardEntry => {
    const items = problems.filter((p) => p.scorecardCell === name);
    if (items.length === 0) return { name, text: `${DECISION_DOT.green} ${SCORECARD_CLEAN_TEXT[name]}` };
    const top = items.reduce((acc, p) => worse(acc, p.severity), "green" as DecisionSeverity);
    const atTop = items.filter((p) => p.severity === top);
    const title = clip(atTop[0]!.title.replace(/[.\s]+$/, ""), SCORECARD_TITLE_MAX_CHARS);
    return { name, text: `${DECISION_DOT[top]} ${title}${atTop.length > 1 ? `, +${atTop.length - 1} more` : ""}` };
  });
  return [...cells, { name: SCORECARD_DECISIONS_CELL, text: decisionsCellText(decisions) }];
}

/** The lines of the Check after merge list: one per distinct check, listing every requirement it covers. */
export function checkAfterMergeLines(problems: readonly PageProblem[]): { requirements: string[]; check: string }[] {
  const byCheck = new Map<string, string[]>();
  for (const p of problems) {
    if (!p.afterMerge) continue;
    const requirements = byCheck.get(p.afterMerge) ?? [];
    for (const r of p.requirements) if (!requirements.includes(r)) requirements.push(r);
    byCheck.set(p.afterMerge, requirements);
  }
  return [...byCheck].map(([check, requirements]) => ({ requirements, check }));
}

/** One row of the Coverage table. */
export interface CoverageRow {
  /** The statement id of the requirement; empty for a page built from reports. */
  id: string;
  requirement: string;
  dot: string;
  status: string;
  method: string;
  proof: string;
  review: string;
}

/** One row per stored result: the status as a dot and words, the method, the quoted proof and what the problems say about it. */
export function buildCoverage(input: PageInput, problems: readonly PageProblem[]): CoverageRow[] {
  const testRunCommand = input.report?.testRun?.command;
  const changed = (input.shouldChanges ?? []).filter((c) => !input.results.some((r) => r.id === c.id)).map(
    (c): CoverageRow => ({
      id: c.id,
      requirement: c.label,
      dot: DECISION_DOT.green,
      status: c.status,
      method: "none",
      proof: "-",
      review: c.replacedBy.length > 0 ? `Replaced by ${c.replacedBy.join(", ")}` : "-",
    }),
  );
  const rows = input.results.map((r) => {
    const entry = entryFor(input.report, r);
    const isTestRun = r.kind === "check" && testRunCommand !== undefined && (r.name ?? "").includes(testRunCommand);
    const a = input.verify === VERIFY_STATUS.ran ? assess(r, entry, isTestRun && input.baseComparison !== undefined, plannedFor(input, r)) : ({ word: "not reported", severity: "yellow" } as Assessment);
    const key = resultKey(r);
    const touching = problems.filter((p) => problemKeys(p).includes(key));
    const severity = touching.reduce((acc, p) => worse(acc, p.severity), a.severity);
    const proof = entry?.proof.trim() ? `"${quoteProof(entry.proof)}"` : r.artifacts.join(", ") || "-";
    return {
      id: r.id ?? "",
      requirement: resultLabel(r),
      dot: DECISION_DOT[severity],
      status: a.word,
      method: entry?.method ?? "none",
      proof,
      review: touching.length > 0 ? touching.map((p) => p.title).join("; ") : "-",
    };
  });
  return [...rows, ...changed];
}

/** The change's size from `git diff --stat`'s last line, or undefined when it has none. */
export function parseDiffStat(stat: string): { files: number; added: number; removed: number } | undefined {
  const line = stat.trim().split("\n").pop() ?? "";
  const files = /(\d+) files? changed/.exec(line);
  if (!files) return undefined;
  return { files: Number(files[1]), added: Number(/(\d+) insertions?\(\+\)/.exec(line)?.[1] ?? 0), removed: Number(/(\d+) deletions?\(-\)/.exec(line)?.[1] ?? 0) };
}
