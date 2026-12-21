import type { Statement } from "../store/store.js";
import type { BaseComparison } from "./base-tests.js";
import {
  FACTORY_SHOULD,
  NEXT_NOBODY,
  STATEMENT_AUTHOR,
  STATEMENT_KIND,
  STATEMENT_NEXT,
  VERDICT_STATUS,
  VERIFY_STATUS,
  statementRole,
  type VerifyStatus,
  type RequirementStatus,
} from "./constants.js";
import { effectiveStatuses } from "./effective-status.js";
import { openThreads } from "./threads.js";
import { renderEvidenceMarkdown, type CheckedScenario, type CheckedStep, type EvidenceMarkdownInput, type ReviewStanding } from "./evidence.js";
import {
  afterMergeProblem,
  cellFor,
  mergeProblem,
  resultLabel,
  type PageDecision,
  type PageInput,
  type PageProblem,
  type ShouldChange,
  type PageResult,
} from "./evidence-page.js";
import type { ProblemGroup, ReviewReport } from "./review.js";
import type {
  CheckVerdictData,
  ChoiceData,
  CriterionVerdictData,
  DroppedFrameData,
  JudgedVerdictData,
  LaterProblemData,
  ProblemData,
  TestRunVerdictData,
  WalkthroughVerdictData,
} from "./statements.js";
import type { VerifyReport } from "./verify-report.js";

const COMMENT_SEPARATOR = " ";

/** What the page needs that statement rows do not hold: where verify and the base comparison stand, and the write-up prose. */
export interface RowsPageExtras {
  verify: VerifyStatus;
  baseComparison: BaseComparison | undefined;
  /** The verify report's write-up, which is shown in the collapsed block and is not a statement. */
  writeUp: string;
  /** Prefix for each stored result's artifact paths; empty for the round's own folder, `round-N/` for the bundle. */
  artifactPrefix: string;
  /** The method the approved plan expected for each numbered item, keyed "AC 3" or "DoD 1". */
  plannedMethods?: PageInput["plannedMethods"];
}

/** The page's inputs as rebuilt from the rows of one round. */
export interface RowsPage {
  page: PageInput;
  /** The problems factory wrote itself, with the later problems of verify folded in; they are not derived a second time. */
  derived: PageProblem[];
  walkthrough: CheckedScenario[];
  /** The problems raised in earlier rounds that are still open in this one, each with the round it was raised in. */
  carriedProblems: PageProblem[];
  /** The choices raised in earlier rounds that are still open in this one. */
  carriedDecisions: PageDecision[];
}

type Entry = VerifyReport["criteria"][number];
type Dated<T> = T & { id: string };

/** How the page names a should: its task item ("AC 3"), or its title for one factory or the operator wrote. */
function shouldLabel(s: Statement): string {
  const d = s.data as { source?: "ac" | "dod"; number?: number } | null;
  return d?.source !== undefined && d.number !== undefined ? `${d.source === "ac" ? "AC" : "DoD"} ${d.number}` : s.title;
}

const dataOf = (s: Statement): Record<string, unknown> => (s.data ?? {}) as Record<string, unknown>;
const has = (s: Statement, key: string): boolean => key in dataOf(s);
const asData = <T>(s: Statement): T => dataOf(s) as T;
const byRole = (rows: readonly Statement[], kind: string, role: string): Statement[] => rows.filter((s) => s.kind === kind && statementRole(s.author) === role);

/**
 * Rebuilds the page's existing input types from the statements of a run, for one round: the verify report's
 * criteria, checks, test rerun, walkthrough and decisions from verify's rows; the stored results from factory's
 * judged verdicts; the review's problems and decisions from review's rows; and the problems factory wrote.
 * Each rebuilt problem, decision and requirement carries the id of the row it came from. `statements` is the
 * run's rows of every round, because the shoulds are written once, in the first round.
 */
export function pageFromStatements(statements: readonly Statement[], round: number, extras: RowsPageExtras): RowsPage {
  const shoulds = statements.filter((s) => s.kind === STATEMENT_KIND.should);
  const rows = statements.filter((s) => s.round === round && s.kind !== STATEMENT_KIND.should);
  const verify = rows.filter((s) => statementRole(s.author) === STATEMENT_AUTHOR.verify);
  const factory = rows.filter((s) => statementRole(s.author) === STATEMENT_AUTHOR.factory);
  const review = rows.filter((s) => statementRole(s.author) === STATEMENT_AUTHOR.review);
  const statuses = effectiveStatuses(statements, round);
  const effective = new Map(statuses.map((e) => [e.should, e.status]));
  const shouldChanges: ShouldChange[] = statuses
    .filter((e) => e.status === VERDICT_STATUS.replaced || e.status === VERDICT_STATUS.withdrawn)
    .map((e) => ({ id: e.should, label: shouldLabel(shoulds.find((s) => s.ref === e.should)!), status: e.status, replacedBy: e.replacedBy ?? [] }));

  const judged = byRole(factory, STATEMENT_KIND.verdict, STATEMENT_AUTHOR.factory).filter((s) => has(s, "artifacts"));
  const results: PageResult[] = judged.map((v) => {
    const d = asData<JudgedVerdictData & { source?: "ac" | "dod"; number?: number; check?: string }>(v);
    const isCheck = d.check !== undefined;
    return {
      kind: isCheck ? "check" : d.source!,
      number: isCheck ? null : d.number!,
      name: isCheck ? d.check! : null,
      text: d.text,
      result: v.status === VERDICT_STATUS.pass ? "pass" : "fail",
      artifacts: d.artifacts.map((a) => extras.artifactPrefix + a),
      note: d.note,
      id: v.replyTo[0] ?? v.ref,
      proofRejected: d.proofRejected,
      hunksAccepted: d.hunksAccepted,
    };
  });
  const rejected = new Set(judged.filter((v) => asData<JudgedVerdictData>(v).proofRejected !== null).flatMap((v) => v.replyTo));

  const verdicts = byRole(verify, STATEMENT_KIND.verdict, STATEMENT_AUTHOR.verify);
  const entryOf = (v: Statement, extra: Record<string, unknown>, status = v.status as RequirementStatus) => {
    const proof = v.proof[0];
    const qualifier = extra.qualifier as string | undefined;
    return {
      ...(status === "qualified pass"
        ? { status, qualifier: qualifier ?? "No qualifier stored" }
        : { status }),
      method: extra.method as Entry["method"],
      proof: proof?.excerpt ?? "",
      artifacts: proof?.artifacts ?? [],
      note: v.body,

    };
  };
  const criteria: Entry[] = verdicts
    .filter((v) => has(v, "source"))
    .map((v) => {
      const d = asData<CriterionVerdictData>(v);
      const now = v.replyTo.map((ref) => effective.get(ref)).find((status) => status !== undefined);
      const overridden = now !== undefined && now !== v.status && !v.replyTo.some((ref) => rejected.has(ref));
      return { kind: d.source, number: d.number, ...entryOf(v, { ...d }, overridden ? now as RequirementStatus : undefined) };
    });
  const checks: VerifyReport["checks"] = verdicts.filter((v) => has(v, "check")).map((v) => ({ name: asData<CheckVerdictData>(v).check, ...entryOf(v, { ...asData<CheckVerdictData>(v) }) }));

  const walkthroughVerdicts = verdicts.filter((v) => has(v, "scenario"));
  const dropped = new Map(
    byRole(factory, STATEMENT_KIND.verdict, STATEMENT_AUTHOR.factory)
      .filter((s) => has(s, "reason"))
      .map((s) => [`${asData<DroppedFrameData>(s).scenario}\u0000${asData<DroppedFrameData>(s).step}`, asData<DroppedFrameData>(s).reason]),
  );
  const walkthrough: CheckedScenario[] = [];
  const rawWalkthrough: VerifyReport["walkthrough"] = [];
  for (const v of walkthroughVerdicts) {
    const d = asData<WalkthroughVerdictData>(v);
    let scenario = walkthrough.find((s) => s.scenario === d.scenario);
    if (!scenario) {
      scenario = { scenario: d.scenario, spec: d.spec, steps: [] };
      walkthrough.push(scenario);
      rawWalkthrough.push({ scenario: d.scenario, spec: d.spec, steps: [] });
    }
    const frame = v.status === VERDICT_STATUS.pass ? v.proof[0]?.artifacts[0] : undefined;
    const reason = dropped.get(`${d.scenario}\u0000${d.step}`);
    const step: CheckedStep =
      frame !== undefined && reason === undefined
        ? { step: d.text, caption: d.caption, frame }
        : { step: d.text, caption: d.caption, notObserved: reason ?? d.notObserved ?? d.caption };
    scenario.steps.push(step);
    rawWalkthrough.find((s) => s.scenario === d.scenario)!.steps.push({ step: d.text, caption: d.caption, ...(frame !== undefined ? { frame } : { notObserved: d.notObserved ?? d.caption }) });
  }

  const testRunRow = verdicts.find((v) => has(v, "command") && has(v, "exitCode"));
  const testRun: VerifyReport["testRun"] = testRunRow && {
    command: asData<TestRunVerdictData>(testRunRow).command,
    exitCode: asData<TestRunVerdictData>(testRunRow).exitCode,
    transcript: testRunRow.proof[0]?.artifacts[0] ?? "",
    ...(testRunRow.body ? { excerpt: testRunRow.body } : {}),
    ...(asData<TestRunVerdictData>(testRunRow).failures.length > 0 ? { failures: asData<TestRunVerdictData>(testRunRow).failures } : {}),
  };
  const driveShould = shoulds.find((s) => (s.data as { key?: string } | null)?.key === FACTORY_SHOULD.driveGuidance.key);
  const driveRow = driveShould && verdicts.find((v) => v.replyTo.includes(driveShould.ref));

  const decisions = byRole(verify, STATEMENT_KIND.choice, STATEMENT_AUTHOR.verify).map((c): Dated<VerifyReport["decisions"][number]> => {
    const requirement = asData<ChoiceData>(c).requirement;
    return { severity: c.severity!, text: c.title, ...(requirement ? { requirement } : {}), id: c.ref };
  });
  const report: VerifyReport | undefined =
    extras.verify === VERIFY_STATUS.ran
      ? {
          writeUp: extras.writeUp,
          driveGuidance: { found: driveRow?.status === VERDICT_STATUS.pass, source: driveRow?.body ?? "" },
          criteria,
          checks,
          walkthrough: rawWalkthrough,
          stepVerdicts: [],
          decisions,
          ...(testRun ? { testRun } : {}),
        }
      : undefined;

  const reviewProblems: ReviewReport["problems"] = byRole(review, STATEMENT_KIND.problem, STATEMENT_AUTHOR.review).map((p) => {
    const d = asData<ProblemData>(p);
    return {
      id: p.ref,
      title: p.title,
      severity: p.severity!,
      group: d.group,
      requirements: d.requirements,
      expected: d.expected,
      actual: d.actual,
      comments: d.comments.join(COMMENT_SEPARATOR),
      proposedFix: d.proposedFix,
      ...(p.replaces.length > 0 ? { replaces: [...p.replaces] } : {}),
      next: p.next ?? NEXT_NOBODY,
      ...(d.checkAfterMerge !== undefined ? { checkAfterMerge: d.checkAfterMerge } : {}),
    } as ReviewReport["problems"][number];
  });
  const reviewDecisions: ReviewReport["decisions"] = byRole(review, STATEMENT_KIND.choice, STATEMENT_AUTHOR.review).map(
    (c) => ({ id: c.ref, text: c.title, severity: c.severity!, requirement: asData<ChoiceData>(c).requirement, context: asData<ChoiceData>(c).context, ...(c.replaces.length > 0 ? { replaces: [...c.replaces] } : {}) }) as ReviewReport["decisions"][number],
  );

  const derived = byRole(factory, STATEMENT_KIND.problem, STATEMENT_AUTHOR.factory).map((p): PageProblem => {
    const d = asData<ProblemData>(p);
    return {
      severity: p.severity!,
      group: d.group as ProblemGroup,
      title: p.title,
      requirements: d.requirements,
      expected: d.expected,
      actual: d.actual,
      comments: d.comments,
      proposedFix: d.proposedFix,
      scorecardCell: cellFor(d.group, d.requirements),
      ...(d.afterMerge !== undefined ? { afterMerge: d.afterMerge } : {}),
      ids: [p.ref],
      next: p.next,
    };
  });
  // A requirement checked only after merge: verify's problem folds into factory's problem for the same result, as the report-based page does.
  const later: PageProblem[] = [];
  for (const row of verify.filter((s) => s.kind === STATEMENT_KIND.problem && s.next === STATEMENT_NEXT.later)) {
    const d = asData<LaterProblemData & { check?: string; source?: "ac" | "dod"; number?: number }>(row);
    const result = results.find((r) => (d.check !== undefined ? r.kind === "check" && r.name === d.check : r.kind === d.source && r.number === d.number));
    const target: PageResult = result ?? { kind: d.check !== undefined ? "check" : d.source!, number: d.number ?? null, name: d.check ?? null, text: "", result: "fail", artifacts: [], note: "" };
    const problem = { ...afterMergeProblem(target, row.body), ids: [row.ref] };
    const at = derived.findIndex((p) => p.requirements.length === 1 && p.requirements[0] === problem.requirements[0]);
    if (at >= 0) derived[at] = mergeProblem(derived[at]!, problem);
    else later.push(problem);
  }

  const page: PageInput = {
    report,
    verify: extras.verify,
    review: { problems: reviewProblems, decisions: reviewDecisions },
    results,
    walkthrough,
    baseComparison: extras.baseComparison,
    ...(shouldChanges.length > 0 ? { shouldChanges } : {}),
    ...(extras.plannedMethods ? { plannedMethods: extras.plannedMethods } : {}),
  };
  const carried = openThreads(statements, { raisedBefore: round, throughRound: round });
  const carriedProblems = carried.filter((s) => s.kind === STATEMENT_KIND.problem).map(carriedProblem);
  const carriedDecisions = carried.filter((s) => s.kind === STATEMENT_KIND.choice).map(carriedDecision);
  return { page, derived: [...later, ...derived], walkthrough, carriedProblems, carriedDecisions };
}

/** An open problem of an earlier round as a page problem; one written by verify for a check after merge has no group or requirements of its own. */
function carriedProblem(p: Statement): PageProblem {
  const d = dataOf(p) as Partial<ProblemData>;
  const later = p.next === STATEMENT_NEXT.later;
  const group: ProblemGroup = d.group ?? (later || p.next === STATEMENT_NEXT.verify ? "unobserved or weakly checked" : "wrong or missing");
  const requirements = d.requirements ?? [];
  const afterMerge = d.afterMerge ?? d.checkAfterMerge ?? (later && d.group === undefined ? p.body : undefined);
  return {
    severity: p.severity ?? "yellow",
    group,
    title: p.title,
    requirements,
    expected: d.expected ?? "",
    actual: d.actual ?? (d.group === undefined ? p.body : ""),
    comments: d.comments ?? [],
    proposedFix: d.proposedFix ?? "",
    scorecardCell: cellFor(group, requirements),
    ...(afterMerge ? { afterMerge } : {}),
    ids: [p.ref],
    ...(p.replaces.length > 0 ? { replaces: [...p.replaces] } : {}),
    raisedInRound: p.round,
    next: p.next,
  };
}

/** An open choice of an earlier round as a page decision. */
function carriedDecision(c: Statement): PageDecision {
  const d = dataOf(c) as Partial<ChoiceData>;
  return { severity: c.severity ?? "yellow", text: c.title, requirement: d.requirement ?? "", context: d.context ?? "", ids: [c.ref], ...(c.replaces.length > 0 ? { replaces: [...c.replaces] } : {}), raisedInRound: c.round };
}

/** Everything the evidence page needs that is not a statement: the task, the steps, the git facts and the review's standing. */
export type EvidenceFromRowsInput = Omit<EvidenceMarkdownInput, "report" | "results" | "walkthrough" | "verify" | "baseComparison" | "review"> &
  RowsPageExtras & {
    round: number;
    /** Where the round's review stands and its prose; its problems and decisions come from the rows. Absent when the round has no review. */
    review: Pick<ReviewStanding, "blocking" | "markdown" | "fixRounds"> | undefined;
  };

/**
 * The evidence.md of a round, rendered from the run's statements: the same page as the one built from the
 * reports, with each problem, decision and coverage row showing its statement id.
 */
export function renderEvidenceFromStatements(input: EvidenceFromRowsInput, statements: readonly Statement[]): string {
  const { page, derived, walkthrough, carriedProblems, carriedDecisions } = pageFromStatements(statements, input.round, input);
  const { round: _round, writeUp: _writeUp, artifactPrefix: _prefix, review, ...rest } = input;
  return renderEvidenceMarkdown({
    ...rest,
    verify: input.verify,
    baseComparison: input.baseComparison,
    report: page.report,
    walkthrough,
    results: page.results,
    review: review && { ...review, problems: page.review?.problems ?? [], decisions: page.review?.decisions ?? [] },
    derivedProblems: derived,
    carriedProblems,
    carriedDecisions,
    ...(page.shouldChanges ? { shouldChanges: page.shouldChanges } : {}),
  });
}
