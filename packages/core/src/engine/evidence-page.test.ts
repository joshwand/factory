import { describe, expect, it } from "vitest";
import {
  buildCoverage,
  buildProblems,
  checkAfterMergeLines,
  computeScorecard,
  decisionsCellText,
  mergeDecisions,
  parseDiffStat,
  requirementKey,
  requirementKeys,
  worse,
  type PageInput,
  type PageProblem,
  type PageResult,
} from "./evidence-page.js";
import type { ReviewReport } from "./review.js";
import type { VerifyReport } from "./verify-report.js";

const result = (over: Partial<PageResult> & Pick<PageResult, "kind" | "number">): PageResult => ({ name: null, text: "item text", result: "pass", artifacts: [], note: "", ...over });
const entry = { status: "pass" as const, method: "test" as const, proof: "p", artifacts: [] as string[], note: "n" };
const reportOf = (over: Partial<VerifyReport> = {}): VerifyReport =>
  ({ writeUp: "w", driveGuidance: { found: true, source: "s" }, criteria: [], checks: [], walkthrough: [], stepVerdicts: [], decisions: [], ...over }) as VerifyReport;
const reviewProblem = (over: Partial<ReviewReport["problems"][number]> = {}): ReviewReport["problems"][number] => ({
  title: "Something is wrong",
  severity: "yellow",
  group: "wrong or missing",
  next: "fix",
  requirements: [],
  expected: "",
  actual: "it breaks",
  comments: "",
  proposedFix: "fix it",
  ...over,
});
const pageInput = (over: Partial<PageInput> = {}): PageInput => ({
  report: reportOf(),
  verify: "ran",
  review: undefined,
  results: [],
  walkthrough: [],
  baseComparison: undefined,
  ...over,
});
const problem = (over: Partial<PageProblem>): PageProblem => ({
  severity: "yellow",
  group: "wrong or missing",
  title: "t",
  requirements: [],
  expected: "",
  actual: "a",
  comments: [],
  proposedFix: "f",
  scorecardCell: "Correctness",
  ...over,
});

describe("severity", () => {
  it("orders red above yellow above green", () => {
    expect(worse("green", "yellow")).toBe("yellow");
    expect(worse("red", "yellow")).toBe("red");
    expect(worse("green", "green")).toBe("green");
  });
});

describe("requirementKey", () => {
  it("reads numbered items by id (one key per number) and other requirements by their whole text", () => {
    expect(requirementKey("AC 5: one log line")).toBe("AC 5");
    expect(requirementKey("ac5")).toBe("AC 5");
    expect(requirementKeys("DoD 1 and 2: memory")).toEqual(["DoD 1", "DoD 2"]);
    expect(requirementKeys("AC 1, 3: x")).toEqual(["AC 1", "AC 3"]);
    expect(requirementKey("Scenario A: Copilot session")).toBe("scenario a copilot session");
    expect(requirementKey("Description: a")).not.toBe(requirementKey("Description: b"));
  });
});

describe("computeScorecard", () => {
  const cells = (problems: PageProblem[]) => Object.fromEntries(computeScorecard(problems, []).map((c) => [c.name, c.text]));

  it("names the single item of each cell", () => {
    const c = cells([
      problem({ title: "A bug", scorecardCell: "Correctness", severity: "red" }),
      problem({ title: "A gap", scorecardCell: "Completeness" }),
      problem({ title: "Not shown", scorecardCell: "Verification" }),
      problem({ title: "Rule broken", scorecardCell: "Compliance", severity: "green" }),
    ]);
    expect(c).toMatchObject({ Correctness: "🔴 A bug", Completeness: "🟡 A gap", Verification: "🟡 Not shown", Compliance: "🟢 Rule broken" });
  });

  it("names the worst item and counts the others at the same severity", () => {
    const c = cells([
      problem({ title: "first", scorecardCell: "Completeness" }),
      problem({ title: "second", scorecardCell: "Completeness" }),
      problem({ title: "third", scorecardCell: "Completeness" }),
    ]);
    expect(c.Completeness).toBe("🟡 first, +2 more");
  });

  it("lets the worst severity win and does not count lesser items", () => {
    const c = cells([
      problem({ title: "minor", scorecardCell: "Verification", severity: "green" }),
      problem({ title: "blocker", scorecardCell: "Verification", severity: "red" }),
      problem({ title: "medium", scorecardCell: "Verification" }),
    ]);
    expect(c.Verification).toBe("🔴 blocker");
  });

  it("reads green with what was shown when a cell has no items, and counts decisions by severity", () => {
    const decisions = [{ severity: "yellow" as const }, { severity: "yellow" as const }, ...Array.from({ length: 5 }, () => ({ severity: "green" as const }))];
    const card = computeScorecard([], decisions);
    expect(card.map((c) => c.name)).toEqual(["Correctness", "Completeness", "Verification", "Compliance", "Agent decisions"]);
    expect(card[0]!.text).toBe("🟢 no bugs found");
    expect(card[4]!.text).toBe("🟡 2 · 🟢 5");
    expect(decisionsCellText([])).toBe("🟢 none");
  });
});

describe("buildProblems", () => {
  it("passes review problems through and routes them to the scorecard cell for their group and requirement", () => {
    const problems = buildProblems(
      pageInput({
        review: {
          decisions: [],
          problems: [
            reviewProblem({ title: "bug", group: "wrong or missing", requirements: [] }),
            reviewProblem({ title: "gap", group: "incomplete", requirements: ["AC 2: x"] }),
            reviewProblem({ title: "unseen", group: "unobserved or weakly checked", requirements: ["AC 3: y"] }),
            reviewProblem({ title: "memory", group: "wrong or missing", requirements: ["DoD 1: memory"] }),
            reviewProblem({ title: "rule", group: "incomplete", requirements: ["AGENTS.md: no memory edits"] }),
          ],
        },
      }),
    );
    expect(Object.fromEntries(problems.map((p) => [p.title, p.scorecardCell]))).toEqual({
      bug: "Correctness",
      gap: "Completeness",
      unseen: "Verification",
      memory: "Compliance",
      rule: "Compliance",
    });
  });

  it("orders by group, then severity", () => {
    const problems = buildProblems(
      pageInput({
        review: {
          decisions: [],
          problems: [
            reviewProblem({ title: "unobserved red", group: "unobserved or weakly checked", severity: "red" }),
            reviewProblem({ title: "wrong green", severity: "green" }),
            reviewProblem({ title: "wrong red", severity: "red" }),
          ],
        },
      }),
    );
    expect(problems.map((p) => p.title)).toEqual(["wrong red", "wrong green", "unobserved red"]);
  });

  it("folds a verify-derived problem into the review problem on the same requirement, keeping the worse severity and group", () => {
    const problems = buildProblems(
      pageInput({
        report: reportOf({ criteria: [{ kind: "ac", number: 4, ...entry, status: "fail", note: "the test fails" }] }),
        results: [result({ kind: "ac", number: 4, result: "fail" })],
        review: {
          decisions: [],
          problems: [reviewProblem({ title: "Gap in AC 4", severity: "yellow", group: "unobserved or weakly checked", requirements: ["AC 4: x"], actual: "only read" })],
        },
      }),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ title: "Gap in AC 4", severity: "red", group: "wrong or missing", scorecardCell: "Correctness" });
    expect(problems[0]!.actual).toContain("only read");
    expect(problems[0]!.actual).toContain("the test fails");
  });

  it("raises a problem for a verify result with no review problem, and none for a clean pass", () => {
    const problems = buildProblems(
      pageInput({
        report: reportOf({
          criteria: [
            { kind: "ac", number: 1, ...entry },
            { kind: "ac", number: 2, ...entry, status: "not reported" },
            { kind: "ac", number: 3, ...entry, status: "qualified pass", qualifier: "not observed in the real app" },
            { kind: "ac", number: 4, ...entry, method: "none" },
          ],
        }),
        results: [1, 2, 3, 4].map((n) => result({ kind: "ac", number: n })),
      }),
    );
    expect(problems.map((p) => p.requirements[0]!.split(":")[0])).toEqual(["AC 2", "AC 3", "AC 4"]);
    expect(problems.every((p) => p.group === "unobserved or weakly checked" && p.severity === "yellow")).toBe(true);
  });

  it("raises a yellow unobserved problem for a pass whose proof factory dropped", () => {
    const problems = buildProblems(
      pageInput({
        report: reportOf({ criteria: [{ kind: "ac", number: 1, ...entry }] }),
        results: [result({ kind: "ac", number: 1, result: "fail", note: "reported as pass but cites no valid artifact or diff hunk" })],
      }),
    );
    expect(problems[0]).toMatchObject({ severity: "yellow", group: "unobserved or weakly checked" });
  });

  it("makes a wholly unobserved first scenario red and a later one yellow, and ignores a partly observed one", () => {
    const problems = buildProblems(
      pageInput({
        walkthrough: [
          { scenario: "Main", steps: [{ notObserved: "a" }] },
          { scenario: "Second", steps: [{ notObserved: "b" }] },
          { scenario: "Third", steps: [{ notObserved: "c" }, { frame: "f.png" }] },
        ],
      }),
    );
    expect(problems.map((p) => [p.requirements[0], p.severity])).toEqual([
      ["Main", "red"],
      ["Second", "yellow"],
    ]);
  });

  it("raises one problem for failures not checked on base (yellow), a red bug for new ones, and none for already failing", () => {
    const base = (status: "new" | "already failing on base" | "not checked on base") => ({
      command: "t",
      exitCode: 1,
      baseSha: "b",
      summary: "",
      entries: [{ test: "x.test.ts a", status, note: "" }],
    });
    expect(buildProblems(pageInput({ baseComparison: base("not checked on base") }))).toHaveLength(1);
    expect(buildProblems(pageInput({ baseComparison: base("new") }))[0]).toMatchObject({ severity: "red", group: "wrong or missing", scorecardCell: "Correctness" });
    expect(buildProblems(pageInput({ baseComparison: base("already failing on base") }))).toHaveLength(0);
  });

  it("raises a red verification problem when verify did not report, with no per-result problems", () => {
    const problems = buildProblems(pageInput({ report: undefined, verify: "missing", results: [result({ kind: "ac", number: 1, result: "fail" })] }));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ severity: "red", scorecardCell: "Verification" });
  });

  it("returns no problems for a clean run, and none from a review that has none", () => {
    const clean = pageInput({
      report: reportOf({ criteria: [{ kind: "ac", number: 1, ...entry }] }),
      results: [result({ kind: "ac", number: 1 })],
      review: { problems: [], decisions: [] },
    });
    expect(buildProblems(clean)).toEqual([]);
    expect(buildProblems(pageInput({ review: undefined }))).toEqual([]);
  });

  it("keeps requirements that share a prefix apart", () => {
    const problems = buildProblems(
      pageInput({
        report: reportOf({ checks: [{ name: "Description: a", ...entry, status: "not reported" }, { name: "Description: b", ...entry }] }),
        results: [result({ kind: "check", number: null, name: "Description: a" }), result({ kind: "check", number: null, name: "Description: b" })],
        review: { decisions: [], problems: [reviewProblem({ title: "About b", requirements: ["Description: b"], group: "incomplete" })] },
      }),
    );
    const about = problems.find((p) => p.title === "About b")!;
    expect(about.comments.join(" ")).toContain('Description: b');
    expect(about.comments.join(" ")).not.toContain("Description: a");
    expect(problems).toHaveLength(2);
    expect(problems.find((p) => p.title !== "About b")!.requirements).toEqual(["Description: a"]);
  });

  it("folds a verify failure for DoD 2 into a review problem named DoD 1 and 2", () => {
    const problems = buildProblems(
      pageInput({
        report: reportOf({ criteria: [{ kind: "dod", number: 2, ...entry, status: "fail" }] }),
        results: [result({ kind: "dod", number: 2, result: "fail" })],
        review: { decisions: [], problems: [reviewProblem({ title: "Memory", requirements: ["DoD 1 and 2: memory"] })] },
      }),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ title: "Memory", severity: "red" });
  });

  it("makes a failing check red", () => {
    const problems = buildProblems(
      pageInput({ report: reportOf({ checks: [{ name: "lint", ...entry, status: "fail" }] }), results: [result({ kind: "check", number: null, name: "lint", result: "fail" })] }),
    );
    expect(problems[0]).toMatchObject({ severity: "red", group: "wrong or missing" });
  });

  it("gives one test-command verdict, with no duplicate, when the agent's extra checks do not name the command factory ran", () => {
    const command = "pnpm -r test";
    const checks = [
      { name: "lint", ...entry },
      { name: "isolation script", ...entry },
    ];
    const input = pageInput({
      report: reportOf({ checks, testRun: { command, exitCode: 1, transcript: "test-run.log", failures: ["a > b"] } }),
      results: checks.map((c) => result({ kind: "check", number: null, name: c.name })),
      baseComparison: { command, exitCode: 1, baseSha: "abc", summary: "s", entries: [{ test: "a > b", status: "new", note: "passes on base" }] },
    });
    const problems = buildProblems(input);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ severity: "red", requirements: [`Full test rerun: ${command}`] });
    expect(buildCoverage(input, problems).map((row) => row.requirement)).toEqual(["lint", "isolation script"]);
  });

  describe("disagreements", () => {
    const withReview = (review: ReviewReport["problems"]) =>
      buildProblems(pageInput({ report: reportOf({ criteria: [{ kind: "ac", number: 5, ...entry }] }), results: [result({ kind: "ac", number: 5 })], review: { decisions: [], problems: review } }));

    it("says in Comments that verify reported pass where review found a bug, without naming an agent", () => {
      const [p] = withReview([reviewProblem({ requirements: ["AC 5: logs"], comments: "lastProbeLog is not cleared" })]);
      expect(p!.comments).toEqual(["lastProbeLog is not cleared", "Verify reported pass for AC 5; review found a problem here."]);
      expect(JSON.stringify(p)).not.toMatch(/reviewer|verify agent/i);
    });

    it("merges a review problem written as Acceptance criterion 5 with verify's AC 5 result", () => {
      const problems = withReview([reviewProblem({ requirements: ["Acceptance criterion 5: logs"], comments: "lastProbeLog is not cleared" })]);
      expect(problems).toHaveLength(1);
      expect(problems[0]!.comments).toContain("Verify reported pass for AC 5; review found a problem here.");
    });

    it("passes review's own comment through when it says the verify result was wrong", () => {
      const [p] = withReview([reviewProblem({ requirements: ["AC 5: logs"], group: "incomplete", comments: "The artifact cited as missing exists at logs/x.log." })]);
      expect(p!.comments[0]).toBe("The artifact cited as missing exists at logs/x.log.");
    });

    it("adds no disagreement for a weak-evidence problem on a pass", () => {
      const [p] = withReview([reviewProblem({ requirements: ["AC 5: logs"], group: "unobserved or weakly checked", severity: "green" })]);
      expect(p!.comments).toEqual([]);
    });
  });

  describe("requirement keys", () => {
    it("reads the spelled-out forms the review prompt shows as the same keys as the short ids", () => {
      expect(requirementKeys("Acceptance criterion 5: one log line")).toEqual(["AC 5"]);
      expect(requirementKeys("Definition of done item 1: docs")).toEqual(["DoD 1"]);
      expect(requirementKeys("Definition of done items 1 and 2")).toEqual(["DoD 1", "DoD 2"]);
      expect(requirementKeys("AC 5")).toEqual(["AC 5"]);
    });
  });

  describe("check after merge", () => {
    it("raises a yellow unobserved problem and a list line for a verify item that can only be checked after merge", () => {
      const problems = buildProblems(
        pageInput({
          report: reportOf({ criteria: [{ kind: "ac", number: 2, ...entry, checkAfterMerge: "the next real implement step behaves differently" }] }),
          results: [result({ kind: "ac", number: 2, text: "next step" })],
        }),
      );
      expect(problems).toHaveLength(1);
      expect(problems[0]).toMatchObject({ severity: "yellow", group: "unobserved or weakly checked", scorecardCell: "Verification" });
      expect(checkAfterMergeLines(problems)).toEqual([{ requirements: ["AC 2: next step"], check: "the next real implement step behaves differently" }]);
    });

    it("makes a review problem flagged for after merge yellow under Unobserved, with one list line holding every requirement of the same check", () => {
      const flagged = buildProblems(pageInput({ review: { decisions: [], problems: [reviewProblem({ severity: "red", group: "wrong or missing", requirements: ["AC 1: x", "AC 2: y"], checkAfterMerge: "watch the next run" })] } }));
      expect(flagged[0]).toMatchObject({ severity: "yellow", group: "unobserved or weakly checked", scorecardCell: "Verification" });
      expect(checkAfterMergeLines(flagged)).toEqual([{ requirements: ["AC 1: x", "AC 2: y"], check: "watch the next run" }]);
      expect(checkAfterMergeLines(buildProblems(pageInput({ review: { decisions: [], problems: [reviewProblem()] } })))).toEqual([]);
    });
  });
});

describe("mergeDecisions", () => {
  it("lists decisions from both reports once by text, most serious first, with no requirement for not asked for", () => {
    const merged = mergeDecisions(
      reportOf({ decisions: [{ severity: "green", text: "Kept X.", requirement: "AC 1: x" }, { severity: "yellow", text: "Dropped Y" }] }),
      { decisions: [{ severity: "yellow", text: "kept x", requirement: "AC 1: x", context: "context" }, { severity: "green", text: "Z", requirement: "not asked for", context: "" }] },
    );
    expect(merged.map((d) => [d.severity, d.text, d.requirement])).toEqual([
      ["yellow", "kept x", "AC 1: x"],
      ["yellow", "Dropped Y", ""],
      ["green", "Z", ""],
    ]);
    expect(merged[0]!.context).toBe("context");
  });
});

describe("buildCoverage", () => {
  it("makes a row per result whose dot agrees with the worst problem naming it", () => {
    const input = pageInput({
      report: reportOf({ criteria: [{ kind: "ac", number: 1, ...entry, proof: "quoted" }, { kind: "dod", number: 1, ...entry, status: "fail", method: "none", proof: "" }] }),
      results: [result({ kind: "ac", number: 1, text: "one" }), result({ kind: "dod", number: 1, text: "memory", result: "fail" })],
      review: { decisions: [], problems: [reviewProblem({ requirements: ["AC 1: one"], title: "AC one is buggy" })] },
    });
    const rows = buildCoverage(input, buildProblems(input));
    expect(rows.map((r) => [r.requirement, r.dot, r.status, r.method, r.proof])).toEqual([
      ["AC 1: one", "🟡", "pass", "test", '"quoted"'],
      ["DoD 1: memory", "🔴", "fail", "none", "-"],
    ]);
    expect(rows[0]!.review).toBe("AC one is buggy");
  });
});

describe("parseDiffStat", () => {
  it("reads the summary line and gives undefined for none", () => {
    expect(parseDiffStat(" a | 2 +-\n 8 files changed, 223 insertions(+), 12 deletions(-)\n")).toEqual({ files: 8, added: 223, removed: 12 });
    expect(parseDiffStat(" 1 file changed, 3 insertions(+)")).toEqual({ files: 1, added: 3, removed: 0 });
    expect(parseDiffStat("")).toBeUndefined();
  });
});

describe("the method the plan expected", () => {
  const input = (method: "observed" | "test" | "read" | "none", plannedMethods?: PageInput["plannedMethods"]) =>
    pageInput({ report: reportOf({ criteria: [{ kind: "ac", number: 1, ...entry, method }] }), results: [result({ kind: "ac", number: 1 })], ...(plannedMethods ? { plannedMethods } : {}) });
  const coverageOf = (i: PageInput) => buildCoverage(i, buildProblems(i))[0]!;

  it("marks a pass by read where the plan said observed as weak, with a yellow problem", () => {
    const i = input("read", { "AC 1": "observed" });
    expect(coverageOf(i)).toMatchObject({ status: "pass, read (plan: observed)", dot: "🟡" });
    expect(buildProblems(i)).toEqual([expect.objectContaining({ severity: "yellow", group: "unobserved or weakly checked", title: expect.stringContaining("only weakly shown") })]);
  });

  it("keeps a pass green when the method is as strong as, or stronger than, the plan's, or the plan named none", () => {
    for (const i of [input("observed", { "AC 1": "test" }), input("read", { "AC 1": "read" }), input("test", { "AC 1": "test" }), input("test"), input("test", { "DoD 1": "observed" })]) {
      expect(coverageOf(i)).toMatchObject({ status: "pass", dot: "🟢" });
      expect(buildProblems(i)).toEqual([]);
    }
  });
});
