import { describe, expect, it } from "vitest";
import type { NewStatement, Statement } from "../store/store.js";
import { renderEvidenceMarkdown, type EvidenceMarkdownInput } from "./evidence.js";
import { pageFromStatements, renderEvidenceFromStatements, type EvidenceFromRowsInput } from "./evidence-from-rows.js";
import type { PageInput } from "./evidence-page.js";
import { run37BaseComparison, run37Report, run37Results, run37Review, run37Walkthrough } from "./__fixtures__/run-37/run-37.js";
import { factoryRows, planStepShouldRows, planStepShoulds, reviewRows, shouldRefsOf, shouldRows, verifyRows } from "./statements.js";
import type { VerifyReport } from "./verify-report.js";

const itemTexts = (kind: "ac" | "dod") => run37Results.filter((r) => r.kind === kind).map((r, i) => ({ index: i + 1, text: r.text, checked: false }));
const task = { acceptanceCriteria: itemTexts("ac"), definitionOfDone: itemTexts("dod") };

const walkthrough = run37Walkthrough.map((s) => ({ scenario: s.scenario, spec: "", steps: s.steps.map((st, i) => ({ step: String(i + 1), caption: "", ...st })) }));
const report: VerifyReport = {
  ...run37Report,
  walkthrough: walkthrough.map((s) => ({ scenario: s.scenario, spec: s.spec, steps: s.steps.map((st) => ({ step: st.step, caption: st.caption, ...(st.frame ? { frame: st.frame } : { notObserved: st.notObserved! }) })) })),
};

/** Rows as the store would hold them: refs in order, the shoulds in round 1 with no step, the rest in `round`. */
function stored(rows: readonly NewStatement[], first: number, round: number, stepId: number | null): Statement[] {
  return rows.map(
    (r, i) =>
      ({
        about: [],
        replyTo: [],
        replaces: [],
        next: null,
        status: null,
        severity: null,
        proof: [],
        body: "",
        data: null,
        ...r,
        id: first + i,
        ref: `s${first + i}`,
        stepId,
        round,
      }) as unknown as Statement,
  );
}

/** The rows of the run 37 fixture for one round. */
function fixtureRows(round: number): Statement[] {
  const shoulds = stored(shouldRows(task), 1, 1, null);
  const refs = shouldRefsOf(shoulds);
  const verify = stored(verifyRows(report, refs, "verify:m"), shoulds.length + 1, round, 10);
  const review = stored(reviewRows(run37Review, refs, "review:m"), shoulds.length + verify.length + 1, round, 11);
  const pageInput: PageInput = { report, verify: "ran", review: run37Review, results: run37Results, walkthrough, baseComparison: run37BaseComparison };
  const factory = stored(factoryRows(pageInput, refs), shoulds.length + verify.length + review.length + 1, round, 12);
  return [...shoulds, ...verify, ...review, ...factory];
}

const common = {
  task: { id: "TASK-172", title: "A title" },
  runId: 37,
  projectSlug: "vsagent",
  diffStat: " 8 files changed, 223 insertions(+), 12 deletions(-)\n",
  branch: "factory/TASK-172-r1",
  baseSha: "abc",
  gitLog: "abc1234 one\n",
  steps: [{ role: "implement", state: "done", costUsd: 0.5, durationMs: 1000, startedAt: null, endedAt: null }],
  capturedFiles: ["factory/git-log.txt"],
} as const;

const fromReports = (): string =>
  renderEvidenceMarkdown({
    ...common,
    report,
    verify: "ran",
    results: run37Results,
    walkthrough,
    baseComparison: run37BaseComparison,
    review: { blocking: true, markdown: run37Review.review, problems: run37Review.problems, decisions: run37Review.decisions, fixRounds: 0 },
  } as EvidenceMarkdownInput);

const fromRows = (round: number, over: Partial<EvidenceFromRowsInput> = {}): string =>
  renderEvidenceFromStatements(
    { ...common, round, verify: "ran", writeUp: report.writeUp, baseComparison: run37BaseComparison, artifactPrefix: "", review: { blocking: true, markdown: run37Review.review, fixRounds: 0 }, ...over } as EvidenceFromRowsInput,
    fixtureRows(round),
  );

const ID_TOKEN = / `s\d+`/g;
const withoutIds = (md: string): string => md.replace(ID_TOKEN, "");

describe("the evidence page rendered from statement rows (run 37 fixture)", () => {
  it.each([1, 2])("is the same page as the report-based one in round %i, apart from the ids", (round) => {
    expect(withoutIds(fromRows(round))).toBe(fromReports());
  });

  it("shows an id on every problem, decision and coverage row", () => {
    const md = fromRows(1);
    const section = (heading: string): string[] => {
      const lines = md.split("\n");
      const rest = lines.slice(lines.indexOf(heading) + 1);
      const end = rest.findIndex((l) => /^## /.test(l) || l.startsWith("<details>"));
      return end < 0 ? rest : rest.slice(0, end);
    };
    const problems = section("## Problems").filter((l) => /^(🔴|🟡|🟢) \*\*/u.test(l));
    expect(problems.length).toBeGreaterThan(5);
    for (const line of problems) expect(line).toMatch(/\*\* (`s\d+` )*`s\d+` · /);
    const decisions = section("## Decisions the agent made").filter((l) => l.startsWith("- "));
    expect(decisions.length).toBeGreaterThan(0);
    for (const line of decisions) expect(line).toMatch(/\*\* `s\d+`/);
    const coverage = section("## Coverage").filter((l) => l.startsWith("| ")).slice(2);
    expect(coverage).toHaveLength(run37Results.length);
    for (const row of coverage) expect(row.split(" | ")[0]).toMatch(/ `s\d+`$/);
  });

  it("keeps the dot, then the bold title, at the start of a problem line, which the web layout depends on", () => {
    const lines = fromRows(1).split("\n").filter((l) => /^(🔴|🟡|🟢) \*\*.+\*\* `s\d+`/u.test(l));
    expect(lines.length).toBeGreaterThan(5);
  });

  it("names a coverage row's should: the should id for an item, the judged verdict's id for a check", () => {
    const md = fromRows(1);
    expect(md).toContain("| AC 1: daemon runs with `NODE_USE_SYSTEM_CA=1` `s1` |");
    const rows = fixtureRows(1);
    const check = rows.find((r) => r.author === "factory" && r.data && "check" in (r.data as object) && (r.data as { check: string }).check.startsWith("Plan edge case"))!;
    expect(md).toContain(`\`${check.ref}\` |`);
  });

  it("lists every id of a problem that folded a factory problem into a review problem", () => {
    const rows = fixtureRows(1);
    const review = rows.find((r) => r.author.startsWith("review") && r.kind === "problem" && (r.data as { requirements: string[] }).requirements.some((q) => q.startsWith("DoD 1")))!;
    const factory = rows.find((r) => r.author === "factory" && r.title === "DoD 1 failed")!;
    expect(fromRows(1)).toMatch(new RegExp(`\\*\\* \`${review.ref}\` \`${factory.ref}\``));
  });

  it("renders a page with no review rows or problems without a Problems heading when nothing is wrong", () => {
    const clean: VerifyReport = { writeUp: "w", driveGuidance: { found: true, source: "s" }, criteria: [], checks: [], walkthrough: [], stepVerdicts: [], decisions: [] };
    const shoulds = stored(shouldRows({ acceptanceCriteria: [], definitionOfDone: [] }), 1, 1, null);
    const verify = stored(verifyRows(clean, shouldRefsOf(shoulds), "verify:m"), shoulds.length + 1, 1, 10);
    const md = renderEvidenceFromStatements({ ...common, round: 1, verify: "ran", writeUp: "w", baseComparison: undefined, artifactPrefix: "", review: undefined } as EvidenceFromRowsInput, [...shoulds, ...verify]);
    expect(md).not.toContain("## Problems");
    expect(md).not.toContain("## Coverage");
  });

  it("still shows factory's problem, with its id, when verify did not report", () => {
    const shoulds = stored(shouldRows({ acceptanceCriteria: [], definitionOfDone: [] }), 1, 1, null);
    const refs = shouldRefsOf(shoulds);
    const factory = stored(factoryRows({ report: undefined, verify: "missing", review: undefined, results: [], walkthrough: [], baseComparison: undefined }, refs), shoulds.length + 1, 1, 12);
    const md = renderEvidenceFromStatements({ ...common, round: 1, verify: "missing", writeUp: "", baseComparison: undefined, artifactPrefix: "", review: undefined } as EvidenceFromRowsInput, [...shoulds, ...factory]);
    expect(md).toMatch(/🔴 \*\*Verification did not report, so nothing was shown\*\* `s\d+` · no requirement/u);
  });

  it("shows a frame factory dropped as Not observed with its reason", () => {
    const shoulds = stored(shouldRows({ acceptanceCriteria: [], definitionOfDone: [] }), 1, 1, null);
    const refs = shouldRefsOf(shoulds);
    const raw: VerifyReport = { writeUp: "w", driveGuidance: { found: true, source: "s" }, criteria: [], checks: [], walkthrough: [{ scenario: "A", spec: "spec", steps: [{ step: "open", frame: "gone.png", caption: "the page" }] }], stepVerdicts: [], decisions: [] };
    const checked = [{ scenario: "A", spec: "spec", steps: [{ notObserved: "the page (frame \"gone.png\" dropped: the file does not exist)" }] }];
    const verify = stored(verifyRows(raw, refs, "verify:m"), shoulds.length + 1, 1, 10);
    const factory = stored(factoryRows({ report: raw, verify: "ran", review: undefined, results: [], walkthrough: checked, baseComparison: undefined }, refs), shoulds.length + verify.length + 1, 1, 12);
    const md = renderEvidenceFromStatements({ ...common, round: 1, verify: "ran", writeUp: "w", baseComparison: undefined, artifactPrefix: "", review: undefined } as EvidenceFromRowsInput, [...shoulds, ...verify, ...factory]);
    expect(md).toContain("| open | **Not observed**: the page (frame \"gone.png\" dropped: the file does not exist) | the page |");
  });

  it("puts the round's folder in front of artifact paths for the bundle", () => {
    const rows = fixtureRows(2).map((r) => (r.author === "factory" && r.data && "artifacts" in (r.data as object) ? { ...r, data: { ...(r.data as object), artifacts: ["a.log"] } } : r));
    const md = renderEvidenceFromStatements({ ...common, round: 2, verify: "ran", writeUp: "w", baseComparison: undefined, artifactPrefix: "round-2/", linkPrefix: "round-2/", review: undefined } as EvidenceFromRowsInput, rows);
    expect(md).toContain("[round-2/a.log](round-2/a.log)");
  });
});

describe("the evidence page with a replaced should and a replaced problem", () => {
  const input = (round: number): EvidenceFromRowsInput =>
    ({ ...common, round, verify: "ran", writeUp: report.writeUp, baseComparison: run37BaseComparison, artifactPrefix: "", review: { blocking: true, markdown: run37Review.review, fixRounds: 0 } }) as EvidenceFromRowsInput;
  const firstAc = (rows: Statement[]): Statement => rows.find((r) => r.kind === "should" && (r.data as { number?: number; source?: string }).source === "ac" && (r.data as { number?: number }).number === 1)!;
  const NEW_SHOULD = "AC 1 as the operator now words it";

  /** Round 2 rows plus an operator should that replaces AC 1. */
  const withReplacedShould = (): Statement[] => {
    const all = fixtureRows(2);
    const old = firstAc(all);
    const rows = all.filter((r) => r.kind !== "verdict" || !r.replyTo.includes(old.ref));
    const next = { ...old, id: 900, ref: "s900", title: NEW_SHOULD, author: "operator", replaces: [old.ref], round: 2, stepId: null, data: { source: "ac", number: 1 } } as Statement;
    // Verify and factory judge the live should in the round of the change, so their verdicts reply to the new one.
    const clones = all.filter((r) => r.kind === "verdict" && r.replyTo.includes(old.ref)).map((r, i) => ({ ...r, id: 901 + i, ref: `s${901 + i}`, replyTo: [next.ref] }) as Statement);
    return [...rows, next, ...clones];
  };

  it("in the round of the change shows the old should as replaced and the new one as not yet judged", () => {
    const md = renderEvidenceFromStatements(input(2), withReplacedShould());
    expect(md).toMatch(/\| AC 1[^|]*`s1` \| [^|]*replaced \|/);
    expect(md).toContain("Replaced by s900");
    expect(md).toMatch(/not yet judged/);
  });

  it("a round later shows no replaced row and judges the new should", () => {
    const rows = withReplacedShould();
    const later = rows.filter((r) => r.kind === "verdict" && r.replyTo.includes("s900")).map((r, i) => ({ ...r, id: 990 + i, ref: `s${990 + i}`, round: 3 }) as Statement);
    const md = renderEvidenceFromStatements(input(3), [...rows, ...later]);
    expect(md).not.toContain("Replaced by");
    expect(md).not.toContain("not yet judged");
    expect(md).toContain("AC 1");
  });

  it("carries only the newest version of a replaced review problem", () => {
    const rows = fixtureRows(1);
    const old = rows.find((r) => r.kind === "problem" && r.author === "review:m")!;
    const next = { ...old, id: 950, ref: "s950", title: "A reworded version of the problem", replaces: [old.ref], round: 2, stepId: 11 } as Statement;
    const md = renderEvidenceFromStatements(input(3), [...rows, next]);
    expect(md).toContain("A reworded version of the problem");
    expect(md).not.toContain(old.title);
    expect(md).toContain(`(replaces \`${old.ref}\`)`);
  });
});

describe("the walkthrough of a run whose plan has step shoulds", () => {
  it("has one row per plan step in plan order, a step verify did not answer as not reported", () => {
    const plan = { scenarios: [{ name: "A", spec: "sa", steps: ["one", "two"] }, { name: "B", spec: "sb", steps: ["three"] }] };
    const steps = stored(planStepShouldRows(plan, 4), 1, 1, null);
    const taskShoulds = stored(shouldRows({ acceptanceCriteria: [], definitionOfDone: [] }), steps.length + 1, 1, null);
    const [s1, , s3] = planStepShoulds(steps);
    const raw: VerifyReport = {
      ...report,
      criteria: [],
      checks: [],
      walkthrough: [],
      decisions: [],
      stepVerdicts: [{ should: s3!.ref, frame: "f/three.png", caption: "three" }, { should: s1!.ref, frame: "f/one.png", caption: "one" }],
    };
    const verify = stored(verifyRows(raw, shouldRefsOf([...steps, ...taskShoulds]), "verify:m", planStepShoulds(steps)), steps.length + taskShoulds.length + 1, 1, 10);
    const { walkthrough } = pageFromStatements([...steps, ...taskShoulds, ...verify], 1, { verify: "ran", baseComparison: undefined, writeUp: "w", artifactPrefix: "" });
    expect(walkthrough.map((s) => [s.scenario, s.steps.map((st) => st.step)])).toEqual([["A", ["one", "two"]], ["B", ["three"]]]);
    expect(walkthrough[0]!.steps[0]).toMatchObject({ frame: "f/one.png" });
    expect(walkthrough[0]!.steps[1]).toMatchObject({ notObserved: expect.stringContaining("no verdict") });
    expect(walkthrough[1]!.steps[0]).toMatchObject({ frame: "f/three.png" });
  });
});
