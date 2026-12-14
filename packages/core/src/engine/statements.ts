import type { TaskDetail } from "../backlog/schemas.js";
import type { NewStatement, Statement, StatementAbout, StatementNext, StatementProof } from "../store/store.js";
import {
  CLAIMS_MET,
  FACTORY_SHOULD,
  PROOF_METHOD,
  STATEMENT_AUTHOR,
  STATEMENT_KIND,
  STATEMENT_NEXT,
  VERDICT_STATUS,
  VERIFY_STATUS,
} from "./constants.js";
import { deriveProblems, requirementKeys, type PageInput, type PageProblem } from "./evidence-page.js";
import type { ReviewReport } from "./review.js";
import { taskItems, type ItemKind } from "./task-items.js";
import type { VerifyReport } from "./verify-report.js";

const ITEM_LABEL: Record<ItemKind, string> = { ac: "AC", dod: "DoD" };
const GROUP_UNOBSERVED = "unobserved or weakly checked";
const BODY_SEPARATOR = "\n\n";

/** What a should row's `data` holds: a task item, or one of factory's own checks. */
type ShouldData = { source: ItemKind; number: number } | { key: string };

/** The refs of the run's shoulds, looked up by task item or by factory check. */
export interface ShouldRefs {
  /** The ref of the should for an acceptance criterion or definition of done item, when the run has one. */
  item(kind: ItemKind, number: number): string | undefined;
  /** The ref of one of factory's own shoulds. */
  factory(key: string): string | undefined;
  /** The ref of the should a requirement text names ("AC 3: ..."), when it names a numbered item the run has. */
  named(requirement: string): string | undefined;
}

/** Reads the shoulds written for a run into a lookup. */
export function shouldRefsOf(shoulds: readonly Pick<Statement, "ref" | "data" | "kind">[]): ShouldRefs {
  const byItem = new Map<string, string>();
  const byKey = new Map<string, string>();
  for (const s of shoulds) {
    if (s.kind !== STATEMENT_KIND.should) continue;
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

/** Who a problem is addressed to: `later` when it can only be checked after merge, `verify` for a gap in the checking, otherwise `fix`. */
export function nextFor(group: string, checkAfterMerge: string | undefined): StatementNext {
  if (checkAfterMerge?.trim()) return STATEMENT_NEXT.later;
  return group === GROUP_UNOBSERVED ? STATEMENT_NEXT.verify : STATEMENT_NEXT.fix;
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
export function verifyRows(report: VerifyReport, refs: ShouldRefs, author: string): NewStatement[] {
  const rows: NewStatement[] = [];
  const later = (label: string, e: ReportedEntry, about: StatementAbout[]): void => {
    const check = e.checkAfterMerge?.trim();
    if (!check) return;
    rows.push({
      kind: STATEMENT_KIND.problem,
      title: `${label} can only be checked after merge`,
      body: check,
      about,
      next: STATEMENT_NEXT.later,
      severity: "yellow",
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
      author,
    });
    later(label, c, should ? [{ type: "statement", ref: should }] : []);
  }
  for (const c of report.checks) {
    rows.push({ kind: STATEMENT_KIND.verdict, title: verdictTitle(c.name, c), body: c.note, status: c.status, proof: proofOf(c), author });
    later(c.name, c, []);
  }
  for (const scenario of report.walkthrough) {
    scenario.steps.forEach((s, index) => {
      const observed = s.frame !== undefined;
      rows.push({
        kind: STATEMENT_KIND.verdict,
        title: `${scenario.scenario}, step ${index + 1}: ${s.step}`,
        body: observed ? s.caption : (s.notObserved ?? s.caption),
        replyTo: [],
        status: observed ? VERDICT_STATUS.pass : VERDICT_STATUS.notReported,
        proof: observed ? [{ method: PROOF_METHOD.observed, artifacts: [s.frame!], hunks: [], excerpt: s.caption }] : [],
        data: { scenario: scenario.scenario, step: index + 1 },
        author,
      });
    });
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
      data: { command: t.command, exitCode: t.exitCode, failures: t.failures ?? [] },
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
    rows.push({ kind: STATEMENT_KIND.choice, title: d.text, body: join([labelled("Requirement", unmatched.join("; "))]), about, severity: d.severity, author });
  }
  return rows;
}

/** The rows a done review step writes from its report. */
export function reviewRows(review: Pick<ReviewReport, "problems" | "decisions">, refs: ShouldRefs, author: string): NewStatement[] {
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
      next: nextFor(p.group, p.checkAfterMerge),
      severity: p.severity,
      author,
    });
  }
  for (const d of review.decisions) {
    const { about, unmatched } = aboutRequirements([d.requirement], refs);
    rows.push({ kind: STATEMENT_KIND.choice, title: d.text, body: join([d.context, labelled("Requirement", unmatched.join("; "))]), about, severity: d.severity, author });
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
    author: STATEMENT_AUTHOR.factory,
  };
}

/**
 * The rows the evidence step writes itself: the problems it derives from weak or failed statuses, rejected
 * proof, unobserved scenarios and the base comparison, and a failing verdict on each task item whose verify
 * result claimed a pass but whose proof was rejected. Entries that name `checkAfterMerge` are left out of the
 * derivation, because the verify step already wrote a later problem for each.
 */
export function factoryRows(input: PageInput, refs: ShouldRefs): NewStatement[] {
  const report = input.report && {
    ...input.report,
    criteria: input.report.criteria.map(({ checkAfterMerge: _c, ...rest }) => rest),
    checks: input.report.checks.map(({ checkAfterMerge: _c, ...rest }) => rest),
  };
  const rows = deriveProblems({ ...input, report: report as VerifyReport | undefined }).map((p) => problemRow(p, refs));
  if (input.verify !== VERIFY_STATUS.ran) return rows;
  for (const r of input.results) {
    if (r.kind === "check" || r.number === null || r.result !== "fail") continue;
    const claimed = input.report?.criteria.find((c) => c.kind === r.kind && c.number === r.number);
    if (!claimed || !CLAIMS_MET.includes(claimed.status)) continue;
    const should = refs.item(r.kind, r.number);
    rows.push({
      kind: STATEMENT_KIND.verdict,
      title: `${ITEM_LABEL[r.kind]} ${r.number}: ${VERDICT_STATUS.fail}, the proof was rejected`,
      body: r.note,
      replyTo: should ? [should] : [],
      status: VERDICT_STATUS.fail,
      author: STATEMENT_AUTHOR.factory,
    });
  }
  return rows;
}
