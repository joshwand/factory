import type { TaskDetail } from "../backlog/schemas.js";
import type { NewStatement, Statement, StatementAbout, StatementNext, StatementProof } from "../store/store.js";
import {
  CLAIMS_MET,
  FIX_NOTE_TITLE,
  type FixSource,
  type ProofRejected,
  FACTORY_SHOULD,
  PROOF_METHOD,
  STATEMENT_AUTHOR,
  STATEMENT_KIND,
  NEXT_NOBODY,
  NO_LONGER_PRODUCED_NOTE,
  REPLACE_REFUSED,
  NOT_REPORTED_STEP_TEXT,
  STATEMENT_NEXT,
  THREAD_STATUS,
  VERDICT_STATUS,
  replyTitle,
  statementRole,
  VERIFY_STATUS,
} from "./constants.js";
import { deriveProblems, requirementKeys, type PageInput, type PageProblem, type PageResult } from "./evidence-page.js";
import type { FixVerdict } from "./fix.js";
import type { ProblemGroup, StoredReviewReport, ThreadVerdict } from "./review.js";
import { replacementIndex, type ReplacementIndex } from "./replacements.js";
import { problemIdentity } from "./threads.js";
import { taskItems, type ItemKind } from "./task-items.js";
import type { PlanScenario } from "./plan.js";
import type { VerifyReport } from "./verify-report.js";

const ITEM_LABEL: Record<ItemKind, string> = { ac: "AC", dod: "DoD" };
const GROUP_UNOBSERVED = "unobserved or weakly checked";
const BODY_SEPARATOR = "\n\n";

/** What a should row's `data` holds: a task item, or one of factory's own checks. */
type ShouldData = { source: ItemKind; number: number } | { key: string } | PlanStepShouldData;

/** What a should for one scenario step of the approved plan keeps; `planStepId` is the plan step whose output listed it. */
export interface PlanStepShouldData {
  scenario: string;
  spec: string;
  /** 1-based position of the step in its scenario. */
  step: number;
  text: string;
  planStepId: number;
}

/** A scenario step of the approved plan, with the ref of its should. */
export interface PlanStepShould {
  ref: string;
  scenario: string;
  spec: string;
  step: number;
  text: string;
}

/** What a verify verdict on a task item keeps beyond its status: the item, how it was shown and the limit of a qualified pass. */
export interface CriterionVerdictData {
  source: ItemKind;
  number: number;
  method: string;
  qualifier?: string;
}
/** What a verify verdict on a check keeps. */
export interface CheckVerdictData {
  check: string;
  method: string;
  qualifier?: string;
}
/** What the verify verdict on the test rerun keeps. */
export interface TestRunVerdictData {
  command: string;
  exitCode: number;
  failures: string[];
}
/** What a verify verdict on one walkthrough step keeps: where it sits, what the step was and what the frame showed or lacked. */
export interface WalkthroughVerdictData {
  scenario: string;
  spec: string;
  /** 1-based position of the step in its scenario. */
  step: number;
  text: string;
  caption: string;
  notObserved?: string;
}
/** What factory's verdict on a walkthrough frame it dropped keeps. */
export interface DroppedFrameData {
  scenario: string;
  step: number;
  /** The Not observed text the page shows. */
  reason: string;
}
/** What factory's judged verdict on one task item or check keeps: the proof it accepted and why a claimed pass was rejected. */
export type JudgedVerdictData = ({ source: ItemKind; number: number } | { check: string }) & {
  text: string;
  artifacts: string[];
  note: string;
  proofRejected: ProofRejected | null;
  hunksAccepted: string[];
};
/** What a problem keeps in separate fields, so the page does not read them out of the body. */
export interface ProblemData {
  group: ProblemGroup;
  requirements: string[];
  expected: string;
  actual: string;
  comments: string[];
  proposedFix: string;
  /** From a review problem. */
  checkAfterMerge?: string;
  /** From a problem factory derived. */
  afterMerge?: string;
}
/** What a verify problem about a requirement that can only be checked after merge keeps: which requirement. */
export type LaterProblemData = { source: ItemKind; number: number } | { check: string };
/** What a choice keeps. */
export interface ChoiceData {
  requirement: string;
  context: string;
}

/** The refs of the run's shoulds, looked up by task item or by factory check. */
export interface ShouldRefs {
  /** The ref of the should for an acceptance criterion or definition of done item, when the run has one. */
  item(kind: ItemKind, number: number): string | undefined;
  /** The ref of one of factory's own shoulds. */
  factory(key: string): string | undefined;
  /** The ref of the should a requirement text names ("AC 3: ..."), when it names a numbered item the run has. */
  named(requirement: string): string | undefined;
}

/** Reads the shoulds written for a run into a lookup; a should the `index` shows as replaced or withdrawn is left out, so a later row about "AC 3" points at the live one. */
export function shouldRefsOf(shoulds: readonly Pick<Statement, "ref" | "data" | "kind">[], index?: ReplacementIndex): ShouldRefs {
  const byItem = new Map<string, string>();
  const byKey = new Map<string, string>();
  for (const s of shoulds) {
    if (s.kind !== STATEMENT_KIND.should) continue;
    if (index && (index.replacedBy.has(s.ref) || index.withdrawn.has(s.ref))) continue;
    const data = s.data as ShouldData | null;
    if (data && "source" in data) byItem.set(`${ITEM_LABEL[data.source]} ${data.number}`, s.ref);
    else if (data && "key" in data) byKey.set(data.key, s.ref);
  }
  return {
    item: (kind, number) => byItem.get(`${ITEM_LABEL[kind]} ${number}`),
    factory: (key) => byKey.get(key),
    named: (requirement) => requirementKeys(requirement).map((k) => byItem.get(k)).find((ref) => ref !== undefined),
  };
}

/**
 * The shoulds factory writes before verify: one per acceptance criterion and definition of done item, with its
 * full text as the title so a later comparison can match it, and one per check factory makes itself.
 */
export function shouldRows(task: Pick<TaskDetail, "acceptanceCriteria" | "definitionOfDone">): NewStatement[] {
  const items = taskItems(task).map(
    (item): NewStatement => ({ kind: STATEMENT_KIND.should, title: item.text, author: STATEMENT_AUTHOR.factory, data: { source: item.kind, number: item.number } satisfies ShouldData }),
  );
  const own = Object.values(FACTORY_SHOULD).map(
    (s): NewStatement => ({ kind: STATEMENT_KIND.should, title: s.text, author: STATEMENT_AUTHOR.factory, data: { key: s.key } satisfies ShouldData }),
  );
  return [...items, ...own];
}

/** The shoulds for the scenario steps of a plan, one per step in plan order: factory writes them when the operator approves the plan. */
export function planStepShouldRows(plan: { scenarios: readonly PlanScenario[] }, planStepId: number): NewStatement[] {
  return plan.scenarios.flatMap((sc) =>
    sc.steps.map(
      (text, index): NewStatement => ({
        kind: STATEMENT_KIND.should,
        title: `${sc.name}, step ${index + 1}: ${text}`,
        author: STATEMENT_AUTHOR.factory,
        data: { scenario: sc.name, spec: sc.spec, step: index + 1, text, planStepId } satisfies PlanStepShouldData,
      }),
    ),
  );
}

/** The step shoulds of the newest approved plan in the run's rows, in plan order. */
export function planStepShoulds(statements: readonly Pick<Statement, "ref" | "data" | "kind">[]): PlanStepShould[] {
  const rows = statements.flatMap((s) => {
    const d = s.kind === STATEMENT_KIND.should ? (s.data as Partial<PlanStepShouldData> | null) : null;
    return d && typeof d.planStepId === "number" ? [{ ref: s.ref, d: d as PlanStepShouldData }] : [];
  });
  const latest = Math.max(0, ...rows.map((r) => r.d.planStepId));
  return rows.filter((r) => r.d.planStepId === latest).map(({ ref, d }) => ({ ref, scenario: d.scenario, spec: d.spec, step: d.step, text: d.text }));
}

/** One plan step with the verdict verify gave it; a step verify did not answer has `notObserved` set to NOT_REPORTED_STEP_TEXT. */
export interface StepVerdict {
  should: PlanStepShould;
  frame?: string;
  caption: string;
  notObserved?: string;
}

/**
 * The verdict of every plan step, in plan order. A verdict naming an id that is not a step should is dropped, the first
 * of two verdicts for one id wins, and a step with no verdict gets NOT_REPORTED_STEP_TEXT as its Not observed text.
 */
export function stepVerdictsInPlanOrder(report: Pick<VerifyReport, "stepVerdicts">, stepShoulds: readonly PlanStepShould[], log?: (message: string) => void): StepVerdict[] {
  const known = new Set(stepShoulds.map((s) => s.ref));
  const given = new Map<string, VerifyReport["stepVerdicts"][number]>();
  for (const v of report.stepVerdicts) {
    if (!known.has(v.should)) log?.(`verify gave a verdict for ${v.should}, which is not a plan step should, so it was dropped`);
    else if (given.has(v.should)) log?.(`verify gave two verdicts for ${v.should}, so the first one was kept`);
    else given.set(v.should, v);
  }
  return stepShoulds.map((should): StepVerdict => {
    const v = given.get(should.ref);
    if (!v) return { should, caption: "", notObserved: NOT_REPORTED_STEP_TEXT };
    return { should, caption: v.caption, ...(v.frame !== undefined ? { frame: v.frame } : { notObserved: v.notObserved }) };
  });
}

/** The verdicts as the walkthrough the page checks: one section per scenario in plan order, one step per plan step. */
export function walkthroughFromStepVerdicts(report: Pick<VerifyReport, "stepVerdicts">, stepShoulds: readonly PlanStepShould[], log?: (message: string) => void): VerifyReport["walkthrough"] {
  const walkthrough: VerifyReport["walkthrough"] = [];
  for (const v of stepVerdictsInPlanOrder(report, stepShoulds, log)) {
    let section = walkthrough.find((w) => w.scenario === v.should.scenario);
    if (!section) walkthrough.push((section = { scenario: v.should.scenario, spec: v.should.spec, steps: [] }));
    section.steps.push({ step: v.should.text, caption: v.caption, ...(v.frame !== undefined ? { frame: v.frame } : { notObserved: v.notObserved ?? NOT_REPORTED_STEP_TEXT }) });
  }
  return walkthrough;
}

/** Who a problem is addressed to: `later` when it can only be checked after merge, `verify` for a gap in the checking, otherwise `fix`. */
export function nextFor(group: string, checkAfterMerge: string | undefined): StatementNext {
  if (checkAfterMerge?.trim()) return STATEMENT_NEXT.later;
  return group === GROUP_UNOBSERVED ? STATEMENT_NEXT.verify : STATEMENT_NEXT.fix;
}

/**
 * The `next` a review problem is stored with: `later` when `checkAfterMerge` is set, else what the reviewer
 * reported (`nobody` is stored as none), else, for a review stored before `next` existed, what its group and
 * `checkAfterMerge` imply.
 */
export function reviewProblemNext(p: { group: string; checkAfterMerge?: string; next?: string }): StatementNext | null {
  if (p.checkAfterMerge?.trim()) return STATEMENT_NEXT.later;
  if (p.next === undefined) return nextFor(p.group, p.checkAfterMerge);
  return p.next === NEXT_NOBODY ? null : (p.next as StatementNext);
}

const join = (parts: readonly (string | undefined)[]): string => parts.filter((p): p is string => p !== undefined && p.trim() !== "").join(BODY_SEPARATOR);
const labelled = (label: string, text: string): string | undefined => (text.trim() ? `${label}: ${text.trim()}` : undefined);

/** The `about` entries for the requirements a problem or choice names, and the names no should answers. */
function aboutRequirements(requirements: readonly string[], refs: ShouldRefs): { about: StatementAbout[]; unmatched: string[] } {
  const about: StatementAbout[] = [];
  const unmatched: string[] = [];
  for (const r of requirements) {
    const ref = refs.named(r);
    if (ref === undefined) unmatched.push(r);
    else if (!about.some((a) => a.type === "statement" && a.ref === ref)) about.push({ type: "statement", ref });
  }
  return { about, unmatched };
}

interface ReportedEntry {
  status: string;
  qualifier?: string;
  method: string;
  proof: string;
  artifacts: string[];
  diffHunks?: { path: string; startLine: number; endLine: number }[];
  note: string;
  checkAfterMerge?: string;
}

const proofOf = (e: ReportedEntry): StatementProof[] => {
  const hunks = e.diffHunks ?? [];
  if (e.artifacts.length === 0 && hunks.length === 0 && e.proof.trim() === "") return [];
  return [{ method: e.method, artifacts: e.artifacts, hunks, excerpt: e.proof.trim() }];
};

const verdictTitle = (label: string, e: Pick<ReportedEntry, "status" | "qualifier">): string =>
  `${label}: ${e.status}${e.status === "qualified pass" && e.qualifier?.trim() ? ` (${e.qualifier.trim()})` : ""}`;

/** The rows a done verify step writes from its report. */
export function verifyRows(report: VerifyReport, refs: ShouldRefs, author: string, stepShoulds: readonly PlanStepShould[] = [], log?: (message: string) => void): NewStatement[] {
  const rows: NewStatement[] = [];
  const later = (label: string, e: ReportedEntry, about: StatementAbout[], data: LaterProblemData): void => {
    const check = e.checkAfterMerge?.trim();
    if (!check) return;
    rows.push({
      kind: STATEMENT_KIND.problem,
      title: `${label} can only be checked after merge`,
      body: check,
      about,
      next: STATEMENT_NEXT.later,
      severity: "yellow",
      data,
      author,
    });
  };
  for (const c of report.criteria) {
    const should = refs.item(c.kind, c.number);
    const label = `${ITEM_LABEL[c.kind]} ${c.number}`;
    rows.push({
      kind: STATEMENT_KIND.verdict,
      title: verdictTitle(label, c),
      body: c.note,
      replyTo: should ? [should] : [],
      status: c.status,
      proof: proofOf(c),
      data: { source: c.kind, number: c.number, method: c.method, ...(c.qualifier?.trim() ? { qualifier: c.qualifier.trim() } : {}) } satisfies CriterionVerdictData,
      author,
    });
    later(label, c, should ? [{ type: "statement", ref: should }] : [], { source: c.kind, number: c.number });
  }
  for (const c of report.checks) {
    rows.push({
      kind: STATEMENT_KIND.verdict,
      title: verdictTitle(c.name, c),
      body: c.note,
      status: c.status,
      proof: proofOf(c),
      data: { check: c.name, method: c.method, ...(c.qualifier?.trim() ? { qualifier: c.qualifier.trim() } : {}) } satisfies CheckVerdictData,
      author,
    });
    later(`check "${c.name}"`, c, [], { check: c.name });
  }
  const walkthroughRows = (scenario: { scenario: string; spec: string }, s: { step: string; frame?: string; caption: string; notObserved?: string }, index: number, replyTo: string[]): void => {
    const observed = s.frame !== undefined;
    rows.push({
      kind: STATEMENT_KIND.verdict,
      title: `${scenario.scenario}, step ${index + 1}: ${s.step}`,
      body: observed ? s.caption : (s.notObserved ?? s.caption),
      replyTo,
      status: observed ? VERDICT_STATUS.pass : VERDICT_STATUS.notReported,
      proof: observed ? [{ method: PROOF_METHOD.observed, artifacts: [s.frame!], hunks: [], excerpt: s.caption }] : [],
      data: {
        scenario: scenario.scenario,
        spec: scenario.spec,
        step: index + 1,
        text: s.step,
        caption: s.caption,
        ...(s.notObserved !== undefined ? { notObserved: s.notObserved } : {}),
      } satisfies WalkthroughVerdictData,
      author,
    });
  };
  if (stepShoulds.length > 0) {
    for (const v of stepVerdictsInPlanOrder(report, stepShoulds, log)) {
      walkthroughRows(v.should, { step: v.should.text, caption: v.caption, ...(v.frame !== undefined ? { frame: v.frame } : { notObserved: v.notObserved }) }, v.should.step - 1, [v.should.ref]);
    }
  } else {
    for (const scenario of report.walkthrough) scenario.steps.forEach((s, index) => walkthroughRows(scenario, s, index, []));
  }
  if (report.testRun) {
    const t = report.testRun;
    const tests = refs.factory(FACTORY_SHOULD.testsPass.key);
    rows.push({
      kind: STATEMENT_KIND.verdict,
      title: `Test rerun: ${t.command} exited ${t.exitCode}`,
      body: t.excerpt?.trim() ?? "",
      replyTo: tests ? [tests] : [],
      status: t.exitCode === 0 ? VERDICT_STATUS.pass : VERDICT_STATUS.fail,
      proof: [{ method: PROOF_METHOD.test, artifacts: [t.transcript], hunks: [], excerpt: t.excerpt?.trim() ?? "" }],
      data: { command: t.command, exitCode: t.exitCode, failures: t.failures ?? [] } satisfies TestRunVerdictData,
      author,
    });
  }
  const drive = refs.factory(FACTORY_SHOULD.driveGuidance.key);
  rows.push({
    kind: STATEMENT_KIND.verdict,
    title: report.driveGuidance.found ? "The repo documents how to drive the app" : "The repo does not document how to drive the app",
    body: report.driveGuidance.source,
    replyTo: drive ? [drive] : [],
    status: report.driveGuidance.found ? VERDICT_STATUS.pass : VERDICT_STATUS.notMet,
    author,
  });
  for (const d of report.decisions) {
    const { about, unmatched } = aboutRequirements(d.requirement ? [d.requirement] : [], refs);
    rows.push({
      kind: STATEMENT_KIND.choice,
      title: d.text,
      body: join([labelled("Requirement", unmatched.join("; "))]),
      about,
      severity: d.severity,
      data: { requirement: d.requirement ?? "", context: "" } satisfies ChoiceData,
      author,
    });
  }
  return rows;
}

/** The rows a done review step writes from its report. */
export function reviewRows(review: Pick<StoredReviewReport, "problems" | "decisions">, refs: ShouldRefs, author: string): NewStatement[] {
  const rows: NewStatement[] = [];
  for (const p of review.problems) {
    const { about, unmatched } = aboutRequirements(p.requirements, refs);
    rows.push({
      kind: STATEMENT_KIND.problem,
      title: p.title,
      body: join([
        labelled("Expected", p.expected),
        labelled("Actual", p.actual),
        labelled("Proposed fix", p.proposedFix),
        labelled("Comments", p.comments),
        labelled("Check after merge", p.checkAfterMerge ?? ""),
        labelled("Requirements", unmatched.join("; ")),
      ]),
      about,
      next: reviewProblemNext(p),
      // A problem for after merge cannot block this run, whatever severity the reviewer gave it.
      severity: p.checkAfterMerge?.trim() ? "yellow" : p.severity,
      ...(p.replaces?.length ? { replaces: [...p.replaces] } : {}),
      data: {
        group: p.group,
        requirements: [...p.requirements],
        expected: p.expected,
        actual: p.actual,
        comments: p.comments.trim() ? [p.comments.trim()] : [],
        proposedFix: p.proposedFix,
        ...(p.checkAfterMerge !== undefined ? { checkAfterMerge: p.checkAfterMerge } : {}),
      } satisfies ProblemData,
      author,
    });
  }
  for (const d of review.decisions) {
    const { about, unmatched } = aboutRequirements([d.requirement], refs);
    rows.push({
      kind: STATEMENT_KIND.choice,
      title: d.text,
      body: join([d.context, labelled("Requirement", unmatched.join("; "))]),
      about,
      severity: d.severity,
      ...(d.replaces?.length ? { replaces: [...d.replaces] } : {}),
      data: { requirement: d.requirement, context: d.context } satisfies ChoiceData,
      author,
    });
  }
  return rows;
}

/** A problem factory derived, as a row: addressed by its group, about the shoulds its requirements name. */
function problemRow(p: PageProblem, refs: ShouldRefs): NewStatement {
  const { about, unmatched } = aboutRequirements(p.requirements, refs);
  return {
    kind: STATEMENT_KIND.problem,
    title: p.title,
    body: join([labelled("Expected", p.expected), labelled("Actual", p.actual), labelled("Proposed fix", p.proposedFix), labelled("Requirements", unmatched.join("; "))]),
    about,
    next: nextFor(p.group, p.afterMerge),
    severity: p.severity,
    data: {
      group: p.group,
      requirements: [...p.requirements],
      expected: p.expected,
      actual: p.actual,
      comments: [...p.comments],
      proposedFix: p.proposedFix,
      ...(p.afterMerge !== undefined ? { afterMerge: p.afterMerge } : {}),
    } satisfies ProblemData,
    author: STATEMENT_AUTHOR.factory,
  };
}

/** The verdict factory writes on one stored result: pass or fail, with the proof it accepted and why it rejected a claimed pass. */
function judgedRow(r: PageResult, refs: ShouldRefs): NewStatement {
  const isItem = r.kind !== "check" && r.number !== null;
  const should = isItem ? refs.item(r.kind as ItemKind, r.number!) : undefined;
  const label = isItem ? `${ITEM_LABEL[r.kind as ItemKind]} ${r.number}` : `check "${r.name}"`;
  const rejected = r.proofRejected ?? null;
  return {
    kind: STATEMENT_KIND.verdict,
    title: rejected ? `${label}: ${VERDICT_STATUS.fail}, the proof was rejected` : `${label}: ${r.result}`,
    body: r.note,
    replyTo: should ? [should] : [],
    status: r.result,
    data: {
      ...(isItem ? { source: r.kind as ItemKind, number: r.number! } : { check: r.name ?? "" }),
      text: r.text,
      artifacts: r.artifacts,
      note: r.note,
      proofRejected: rejected,
      hunksAccepted: r.hunksAccepted ?? [],
    } satisfies JudgedVerdictData,
    author: STATEMENT_AUTHOR.factory,
  };
}

/** A verdict for each walkthrough step whose frame verify cited and factory dropped: not reported, with the reason. */
function droppedFrameRows(input: PageInput): NewStatement[] {
  const rows: NewStatement[] = [];
  input.report?.walkthrough.forEach((scenario, i) =>
    scenario.steps.forEach((step, j) => {
      const checked = input.walkthrough[i]?.steps[j];
      if (step.frame === undefined || !checked || checked.frame !== undefined) return;
      const reason = checked.notObserved ?? "";
      rows.push({
        kind: STATEMENT_KIND.verdict,
        title: `${scenario.scenario}, step ${j + 1}: ${step.step} (the frame was dropped)`,
        body: reason,
        replyTo: [],
        status: VERDICT_STATUS.notReported,
        data: { scenario: scenario.scenario, step: j + 1, reason } satisfies DroppedFrameData,
        author: STATEMENT_AUTHOR.factory,
      });
    }),
  );
  return rows;
}

/**
 * The rows the evidence step writes itself: the problems it derives from weak or failed statuses, rejected
 * proof, unobserved scenarios and the base comparison, a judged verdict on each task item and check (pass or
 * fail, with the proof it accepted), and a verdict for each walkthrough frame it dropped. Entries that name
 * `checkAfterMerge` are left out of the derivation, because the verify step already wrote a later problem for each.
 * Problems about only the shoulds in `notJudged` (refs the round shows as replaced, withdrawn or not yet judged) are left out.
 */
export function factoryRows(input: PageInput, refs: ShouldRefs, notJudged: ReadonlySet<string> = new Set()): NewStatement[] {
  const report = input.report && {
    ...input.report,
    criteria: input.report.criteria.map(({ checkAfterMerge: _c, ...rest }) => rest),
    checks: input.report.checks.map(({ checkAfterMerge: _c, ...rest }) => rest),
  };
  const problems = deriveProblems({ ...input, report: report as VerifyReport | undefined })
    .map((p) => problemRow(p, refs))
    // A should the round shows as replaced, withdrawn or not yet judged is not judged this round, so no problem is derived from verify's status for it.
    .filter((row) => {
      const refsAbout = (row.about ?? []).flatMap((a) => (a.type === "statement" ? [a.ref] : []));
      return refsAbout.length === 0 || !refsAbout.every((ref) => notJudged.has(ref));
    });
  return [...problems, ...input.results.map((r) => judgedRow(r, refs)), ...droppedFrameRows(input)];
}

/** A statement the engine refuses to store, and why. */
export interface RefusedStatement {
  row: NewStatement;
  reason: string;
}

const REPLACEABLE_KINDS: readonly string[] = [STATEMENT_KIND.should, STATEMENT_KIND.problem, STATEMENT_KIND.choice];
const isOperator = (author: string): boolean => statementRole(author) === STATEMENT_AUTHOR.operator;

/** The reason a row's `replaces` is not allowed (run-statements.md, Changing a statement), or undefined when it is. `listed` limits the refs to those the step was shown. */
function replaceRefusal(row: NewStatement, byRefMap: ReadonlyMap<string, Statement>, listed: ReadonlySet<string> | undefined): string | undefined {
  if (!REPLACEABLE_KINDS.includes(row.kind)) return REPLACE_REFUSED.wrongKind;
  for (const ref of row.replaces ?? []) {
    const old = byRefMap.get(ref);
    if (!old) return REPLACE_REFUSED.unknownRef(ref);
    if (listed && !listed.has(ref)) return REPLACE_REFUSED.unlistedRef(ref);
    if (old.kind !== row.kind) return REPLACE_REFUSED.mixedKind(ref);
    if ((row.replyTo ?? []).includes(ref)) return REPLACE_REFUSED.replyTarget(ref);
    if (isOperator(row.author)) continue;
    if (old.kind === STATEMENT_KIND.should) return REPLACE_REFUSED.shouldNotOperator(ref);
    if (statementRole(old.author) !== statementRole(row.author)) return REPLACE_REFUSED.otherRole(ref);
  }
  return undefined;
}

/**
 * Checks the `replaces` of new rows against the run's statements: the kind must be a should, problem or choice,
 * every ref must exist, be of the row's kind and (when `listed` is given) have been listed for the step, a reply
 * never replaces what it answers, a should is replaced only by the operator, and a problem or choice only by
 * its author's role or the operator. A refused row is dropped whole and the others are kept.
 */
export function checkStatementRows(rows: readonly NewStatement[], existing: readonly Statement[], opts: { listed?: ReadonlySet<string> } = {}): { rows: NewStatement[]; refused: RefusedStatement[] } {
  const byRefMap = new Map(existing.map((s) => [s.ref, s]));
  const kept: NewStatement[] = [];
  const refused: RefusedStatement[] = [];
  for (const row of rows) {
    const reason = row.replaces && row.replaces.length > 0 ? replaceRefusal(row, byRefMap, opts.listed) : undefined;
    if (reason === undefined) kept.push(row);
    else refused.push({ row, reason });
  }
  return { rows: kept, refused };
}

/**
 * Checks the withdrawn verdicts among new rows: each must reply to a should, problem or choice of the run (and a
 * listed one, when `listed` is given), written by the verdict's author role or the operator; a should can be
 * withdrawn only by the operator. Other rows pass through.
 */
export function checkWithdrawals(rows: readonly NewStatement[], existing: readonly Statement[], listed?: ReadonlySet<string>): { rows: NewStatement[]; refused: RefusedStatement[] } {
  const byRefMap = new Map(existing.map((s) => [s.ref, s]));
  const kept: NewStatement[] = [];
  const refused: RefusedStatement[] = [];
  for (const row of rows) {
    if (row.kind !== STATEMENT_KIND.verdict || row.status !== THREAD_STATUS.withdrawn) {
      kept.push(row);
      continue;
    }
    const targets = row.replyTo ?? [];
    let reason: string | undefined = targets.length === 0 ? REPLACE_REFUSED.withdrawNoTarget : undefined;
    for (const ref of targets) {
      const target = byRefMap.get(ref);
      if (!target) reason = REPLACE_REFUSED.unknownRef(ref);
      else if (listed && !listed.has(ref)) reason = REPLACE_REFUSED.unlistedRef(ref);
      else if (!REPLACEABLE_KINDS.includes(target.kind)) reason = REPLACE_REFUSED.withdrawKind(ref);
      else if (!isOperator(row.author) && target.kind === STATEMENT_KIND.should) reason = REPLACE_REFUSED.withdrawShould(ref);
      else if (!isOperator(row.author) && statementRole(target.author) !== statementRole(row.author)) reason = REPLACE_REFUSED.withdrawNotAuthor(ref);
      if (reason !== undefined) break;
    }
    if (reason === undefined) kept.push(row);
    else refused.push({ row, reason });
  }
  return { rows: kept, refused };
}

/**
 * The verdict rows for a review's answers to the problems and choices its prompt listed, and the ids it named
 * that factory did not give out. A verdict on an unlisted id is left out and the others are kept. A withdrawn
 * verdict is checked against `existing` (the run's statements): the review can withdraw only its own.
 */
export function reviewVerdictRows(
  verdicts: readonly ThreadVerdict[],
  givenIds: ReadonlySet<string>,
  author: string,
  existing: readonly Statement[] = [],
): { rows: NewStatement[]; rejected: string[]; refused: RefusedStatement[] } {
  const rows: NewStatement[] = [];
  const rejected: string[] = [];
  for (const v of verdicts) {
    if (!givenIds.has(v.id)) {
      rejected.push(v.id);
      continue;
    }
    rows.push({ kind: STATEMENT_KIND.verdict, title: replyTitle(v.id, v.status), body: v.note, replyTo: [v.id], status: v.status, author });
  }
  const checked = checkWithdrawals(rows, existing, givenIds);
  return { rows: checked.rows, rejected, refused: checked.refused };
}

/**
 * The statement factory writes for a fix round it starts itself, such as a failing test rerun or a merge
 * conflict: a note addressed to fix, so the round's input is a statement like any other. It is a note, not a
 * problem, so it is not carried into later rounds or counted as an open red problem.
 */
export function factoryFixNoteRow(source: FixSource, text: string): NewStatement {
  return { kind: STATEMENT_KIND.note, title: FIX_NOTE_TITLE[source], body: text, author: STATEMENT_AUTHOR.factory, next: STATEMENT_NEXT.fix, data: { source } };
}

/**
 * The verdict rows for the fix agent's answers to the statements its round listed. An answer about an id the
 * round did not list, and a decline with no reason, are left out and reported; the others are kept.
 */
export function fixVerdictRows(
  verdicts: readonly FixVerdict[],
  givenIds: ReadonlySet<string>,
  author: string,
): { rows: NewStatement[]; unlisted: string[]; noReason: string[] } {
  const rows: NewStatement[] = [];
  const unlisted: string[] = [];
  const noReason: string[] = [];
  for (const v of verdicts) {
    if (!givenIds.has(v.id)) unlisted.push(v.id);
    else if (v.status === THREAD_STATUS.declined && v.note.trim() === "") noReason.push(v.id);
    else rows.push({ kind: STATEMENT_KIND.verdict, title: replyTitle(v.id, v.status), body: v.note.trim(), replyTo: [v.id], status: v.status, author });
  }
  return { rows, unlisted, noReason };
}

/**
 * Keeps the problems factory or verify writes each round from piling up (run-statements.md, Threads). A new
 * problem row whose identity matches an open earlier problem of the same role is dropped, because the earlier
 * one still applies; an open earlier problem the new rows do not reproduce gets a factory `confirmed` verdict.
 * `openEarlier` is the run's open problems (from `openThreads`); only those written by `role` count, and for
 * verify only its check-after-merge ones, which are the only problems verify writes.
 */
export function reconcileOwnProblems(openEarlier: readonly Statement[], newRows: readonly NewStatement[], role: string): { rows: NewStatement[]; closing: NewStatement[] } {
  const own = openEarlier.filter((s) => s.kind === STATEMENT_KIND.problem && statementRole(s.author) === role);
  const isOwnKind = (r: NewStatement): boolean => r.kind === STATEMENT_KIND.problem && statementRole(r.author) === role;
  const reproduced = new Set(newRows.filter(isOwnKind).map(problemIdentity));
  const stillOpen = new Set(own.map(problemIdentity));
  return {
    rows: newRows.filter((r) => !isOwnKind(r) || !stillOpen.has(problemIdentity(r))),
    closing: own
      .filter((s) => !reproduced.has(problemIdentity(s)))
      .map((s): NewStatement => ({ kind: STATEMENT_KIND.verdict, title: replyTitle(s.ref, THREAD_STATUS.confirmed), body: NO_LONGER_PRODUCED_NOTE, replyTo: [s.ref], status: THREAD_STATUS.confirmed, author: STATEMENT_AUTHOR.factory })),
  };
}
