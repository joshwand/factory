import { describe, expect, it } from "vitest";
import type { NewStatement, Statement } from "../store/store.js";
import { FACTORY_SHOULD, NOT_REPORTED_STEP_TEXT } from "./constants.js";
import type { PageInput } from "./evidence-page.js";
import { run37BaseComparison, run37Report, run37Results, run37Review, run37Walkthrough } from "./__fixtures__/run-37/run-37.js";
import { checkStatementRows, checkWithdrawals, factoryFixNoteRow, factoryRows, fixVerdictRows, nextFor, planStepShouldRows, planStepShoulds, reconcileOwnProblems, reviewProblemNext, reviewRows, reviewVerdictRows, shouldRefsOf, shouldRows, stepVerdictsInPlanOrder, verifyRows, walkthroughFromStepVerdicts } from "./statements.js";
import { replacementIndex } from "./replacements.js";
import type { ReviewReport } from "./review.js";
import type { VerifyReport } from "./verify-report.js";

const itemTexts = (kind: "ac" | "dod") => run37Results.filter((r) => r.kind === kind).map((r, i) => ({ index: i + 1, text: r.text, checked: false }));
const task = { acceptanceCriteria: itemTexts("ac"), definitionOfDone: itemTexts("dod") };

/** The shoulds as the store would hold them: refs s1, s2, ... in order. */
const stored = (rows: readonly NewStatement[]): Statement[] => rows.map((r, i) => ({ ...r, ref: `s${i + 1}`, data: r.data ?? null }) as unknown as Statement);
const shoulds = stored(shouldRows(task));
const refs = shouldRefsOf(shoulds);
const AUTHOR = "verify:m";

describe("shouldRows", () => {
  it("writes one should per acceptance criterion and Definition of Done item, then the four checks of factory", () => {
    expect(shoulds).toHaveLength(9 + 2 + 4);
    expect(shoulds[0]).toMatchObject({ kind: "should", title: "daemon runs with `NODE_USE_SYSTEM_CA=1`", data: { source: "ac", number: 1 }, author: "factory" });
    expect(shoulds[9]).toMatchObject({ title: "architecture reconciliation", data: { source: "dod", number: 1 } });
    expect(shoulds.slice(11).map((s) => (s.data as { key: string }).key)).toEqual(Object.values(FACTORY_SHOULD).map((s) => s.key));
    expect(refs.item("dod", 2)).toBe("s11");
    expect(refs.factory(FACTORY_SHOULD.testsPass.key)).toBe("s13");
  });

  it("stores a long item text in full", () => {
    const text = "x".repeat(5000);
    expect(shouldRows({ acceptanceCriteria: [{ index: 1, text, checked: false }], definitionOfDone: [] })[0]!.title).toBe(text);
  });
});

describe("verifyRows for run 37", () => {
  const rows = verifyRows(run37Report, refs, AUTHOR);
  const of = (kind: string) => rows.filter((r) => r.kind === kind);

  it("writes a verdict for each criterion and check, the test rerun and the drive guidance, and a choice for each decision", () => {
    expect(of("verdict")).toHaveLength(11 + 7 + 1 + 1);
    expect(of("choice")).toHaveLength(2);
    expect(of("problem")).toHaveLength(0);
  });

  it("replies to the should of the same kind and number and stores the status in full, with the qualifier in the title", () => {
    expect(rows[0]).toMatchObject({
      title: "AC 1: qualified pass (not observed in the real app)",
      status: "qualified pass",
      replyTo: ["s1"],
      proof: [{ method: "test", artifacts: [], hunks: [], excerpt: expect.stringContaining("turns on system certificates") }],
    });
    expect(rows[9]).toMatchObject({ title: "DoD 1: fail", status: "fail", replyTo: ["s10"], body: "no `_memory/` change", proof: [] });
  });

  it("writes the test rerun as a verdict on the tests-pass should with the command, exit code and failures as data", () => {
    const rerun = rows.find((r) => r.title.startsWith("Test rerun"))!;
    expect(rerun).toMatchObject({ status: "fail", replyTo: ["s13"], data: { command: "pnpm -r test", exitCode: 1, failures: [] }, proof: [{ method: "test", artifacts: ["full-test.log"] }] });
  });

  it("writes the drive guidance result as a verdict on the drive-guidance should; not found is not met", () => {
    const drive = rows.find((r) => r.title.includes("drive the app"))!;
    expect(drive).toMatchObject({ status: "not met", replyTo: ["s14"], body: "vsagent has no verification skill" });
  });

  it("links a decision to the should its requirement names", () => {
    expect(of("choice")[0]).toMatchObject({ about: [{ type: "statement", ref: "s3" }], severity: "yellow" });
  });

  it("writes a verdict for a criterion the task does not have, replying to nothing", () => {
    const report: VerifyReport = { ...run37Report, criteria: [{ ...run37Report.criteria[0]!, number: 40 }] };
    expect(verifyRows(report, refs, AUTHOR)[0]).toMatchObject({ title: expect.stringContaining("AC 40"), replyTo: [] });
  });

  it("writes a problem for later for each entry that can only be checked after merge", () => {
    const report: VerifyReport = { ...run37Report, criteria: [{ ...run37Report.criteria[1]!, checkAfterMerge: "check the release build" }] };
    const later = verifyRows(report, refs, AUTHOR).find((r) => r.kind === "problem")!;
    expect(later).toMatchObject({ next: "later", severity: "yellow", body: "check the release build", about: [{ type: "statement", ref: "s2" }] });
  });

  it("writes walkthrough steps as verdicts naming their scenario and step, replying to no should", () => {
    const report: VerifyReport = {
      ...run37Report,
      walkthrough: [
        {
          scenario: "Scenario A",
          spec: "s",
          steps: [
            { step: "open it", frame: "frames/a.png", caption: "the page" },
            { step: "close it", notObserved: "the closed page", caption: "" },
          ],
        },
      ],
    };
    const steps = verifyRows(report, refs, AUTHOR).filter((r) => r.data && "scenario" in (r.data as object));
    expect(steps).toEqual([
      expect.objectContaining({ kind: "verdict", status: "pass", replyTo: [], data: { scenario: "Scenario A", spec: "s", step: 1, text: "open it", caption: "the page" }, proof: [expect.objectContaining({ method: "observed", artifacts: ["frames/a.png"] })], body: "the page" }),
      expect.objectContaining({ kind: "verdict", status: "not reported", data: { scenario: "Scenario A", spec: "s", step: 2, text: "close it", caption: "", notObserved: "the closed page" }, proof: [], body: "the closed page" }),
    ]);
  });

  it("writes only the drive guidance verdict for a report with nothing in it", () => {
    const empty: VerifyReport = { writeUp: "", driveGuidance: { found: true, source: "CLAUDE.md" }, criteria: [], checks: [], walkthrough: [], stepVerdicts: [], decisions: [] };
    expect(verifyRows(empty, refs, AUTHOR).map((r) => [r.kind, r.status])).toEqual([["verdict", "pass"]]);
  });
});

describe("reviewRows for run 37", () => {
  const rows = reviewRows(run37Review, refs, "review:m");

  it("writes a problem for each review problem and a choice for each decision", () => {
    expect(rows.filter((r) => r.kind === "problem")).toHaveLength(9);
    expect(rows.filter((r) => r.kind === "choice")).toHaveLength(6);
  });

  it("works out next from the group: fix, or verify for the unobserved or weakly checked group", () => {
    expect(rows.filter((r) => r.kind === "problem").map((r) => r.next)).toEqual(["fix", "fix", "fix", "fix", "verify", "verify", "verify", "verify", "verify"]);
    expect(rows[0]).toMatchObject({ severity: "red", about: [{ type: "statement", ref: "s10" }, { type: "statement", ref: "s11" }], body: expect.stringContaining("Expected: `_memory/` updated") });
    expect(rows[1]).toMatchObject({ about: [{ type: "statement", ref: "s5" }] });
  });

  it("addresses a problem with checkAfterMerge to later, whatever its group", () => {
    const problem = { ...run37Review.problems[0]!, checkAfterMerge: "check after release" };
    expect(nextFor(problem.group, problem.checkAfterMerge)).toBe("later");
    expect(nextFor("unobserved or weakly checked", "x")).toBe("later");
    expect(nextFor("incomplete", undefined)).toBe("fix");
    const review: Pick<ReviewReport, "problems" | "decisions"> = { problems: [problem], decisions: [] };
    expect(reviewRows(review, refs, "review:m")[0]).toMatchObject({ next: "later", body: expect.stringContaining("Check after merge: check after release") });
  });

  it("keeps the fields of a problem and a choice as data", () => {
    const problem = run37Review.problems[0]!;
    expect(rows[0]!.data).toMatchObject({ group: problem.group, requirements: problem.requirements, expected: problem.expected, actual: problem.actual, proposedFix: problem.proposedFix });
    const choice = rows.find((r) => r.kind === "choice")!;
    expect(choice.data).toEqual({ requirement: run37Review.decisions[0]!.requirement, context: run37Review.decisions[0]!.context });
  });

  it("keeps a requirement no should names in the body", () => {
    const decision = rows.find((r) => r.kind === "choice" && r.title.startsWith("Only the supervisors"))!;
    expect(decision).toMatchObject({ about: [{ type: "statement", ref: "s3" }] });
    expect(rows.find((r) => r.title.includes("VS Code still shows"))!.body).toContain("Requirements: Description: user-facing message");
  });
});

describe("factoryRows for run 37", () => {
  const input: PageInput = {
    report: run37Report,
    verify: "ran",
    review: run37Review,
    results: run37Results,
    walkthrough: run37Walkthrough,
    baseComparison: run37BaseComparison,
  };
  const rows = factoryRows(input, refs);

  it("authors the problems it derives itself: failed statuses, unobserved scenarios and the base comparison", () => {
    expect(rows.every((r) => r.author === "factory")).toBe(true);
    const titles = rows.filter((r) => r.kind === "problem").map((r) => r.title);
    expect(titles).toContain("DoD 1 failed");
    expect(titles).toContain("The test failures were not compared with base");
    expect(titles).toContain("No one observed the main user flow");
    expect(titles.filter((t) => t.includes("AC 1"))).toEqual(["AC 1 is only weakly shown"]);
  });

  it("derives no problem about a should the round shows as replaced, withdrawn or not yet judged, and keeps the others", () => {
    const dod1 = refs.item("dod", 1)!;
    const without = factoryRows(input, refs, new Set([dod1]));
    expect(rows.some((r) => r.title === "DoD 1 failed")).toBe(true);
    expect(without.some((r) => r.title === "DoD 1 failed")).toBe(false);
    expect(without.some((r) => r.title === "The test failures were not compared with base")).toBe(true);
    expect(without.filter((r) => r.kind === "problem").length).toBe(rows.filter((r) => r.kind === "problem").length - 1);
  });

  it("addresses a failure to fix and a gap in the checking to verify", () => {
    const next = (title: string) => rows.find((r) => r.title === title)!.next;
    expect(next("DoD 1 failed")).toBe("fix");
    expect(next("The test failures were not compared with base")).toBe("verify");
    expect(next("AC 1 is only weakly shown")).toBe("verify");
  });

  it("writes a new-failure comparison as a red problem addressed to fix", () => {
    const base = { ...run37BaseComparison, entries: [{ test: "a.test.ts x", status: "new" as const, note: "" }] };
    const fresh = factoryRows({ ...input, baseComparison: base }, refs).find((r) => r.title === "Tests that pass on the base commit fail on this change")!;
    expect(fresh).toMatchObject({ severity: "red", next: "fix", author: "factory" });
  });

  it("leaves a check-after-merge entry to the verify step's problem, so it is written once", () => {
    const report: VerifyReport = { ...run37Report, criteria: [{ ...run37Report.criteria[1]!, checkAfterMerge: "check the release build" }] };
    const titles = factoryRows({ ...input, report }, refs).map((r) => r.title);
    expect(titles.some((t) => t.includes("after merge"))).toBe(false);
  });

  it("writes a failing verdict on a should whose claimed pass had its proof rejected", () => {
    const results = run37Results.map((r) => (r.kind === "ac" && r.number === 2 ? { ...r, result: "fail" as const, note: "no proof", proofRejected: "no proof" as const } : r));
    const verdict = factoryRows({ ...input, results }, refs).find((r) => r.kind === "verdict" && r.title.startsWith("AC 2"))!;
    expect(verdict).toMatchObject({
      title: "AC 2: fail, the proof was rejected",
      status: "fail",
      replyTo: ["s2"],
      body: "no proof",
      author: "factory",
      data: { source: "ac", number: 2, proofRejected: "no proof", note: "no proof" },
    });
  });

  it("writes one judged verdict for each stored result, replying to the should of an item and to nothing for a check", () => {
    const verdicts = rows.filter((r) => r.kind === "verdict");
    expect(verdicts).toHaveLength(run37Results.length);
    expect(verdicts[0]).toMatchObject({ title: "AC 1: pass", status: "pass", replyTo: ["s1"], data: { source: "ac", number: 1, proofRejected: null, hunksAccepted: [] } });
    const check = verdicts.find((r) => r.data && "check" in (r.data as object))!;
    expect(check).toMatchObject({ replyTo: [], data: { check: expect.any(String) } });
  });

  it("writes a not-reported verdict, with the reason, for a walkthrough frame it dropped", () => {
    const report: VerifyReport = { ...run37Report, walkthrough: [{ scenario: "A", spec: "s", steps: [{ step: "open", frame: "x.png", caption: "c" }, { step: "close", notObserved: "n", caption: "" }] }] };
    const walkthrough = [{ scenario: "A", spec: "s", steps: [{ notObserved: "c (the frame was dropped: the file does not exist)" }, { notObserved: "n" }] }];
    const dropped = factoryRows({ ...input, report, walkthrough }, refs).filter((r) => r.data && "reason" in (r.data as object));
    expect(dropped).toEqual([expect.objectContaining({ kind: "verdict", status: "not reported", replyTo: [], data: { scenario: "A", step: 1, reason: "c (the frame was dropped: the file does not exist)" } })]);
  });

  it("keeps a problem's group, requirements, expected, actual and fix as data", () => {
    const row = rows.find((r) => r.title === "DoD 1 failed")!;
    expect(row.data).toMatchObject({ group: "wrong or missing", requirements: [expect.stringContaining("DoD 1")], proposedFix: expect.any(String), comments: [] });
  });
});

describe("reviewVerdictRows", () => {
  it("stores a verdict by id and rejects an unlisted id while keeping the valid ones", () => {
    const { rows, rejected } = reviewVerdictRows(
      [
        { id: "s20", status: "confirmed", note: "fixed" },
        { id: "s99", status: "not addressed", note: "made up" },
        { id: "s21", status: "not addressed", note: "still there" },
      ],
      new Set(["s20", "s21"]),
      "review:m",
    );
    expect(rejected).toEqual(["s99"]);
    expect(rows).toMatchObject([
      { kind: "verdict", replyTo: ["s20"], status: "confirmed", title: "Reply to s20: confirmed", body: "fixed", author: "review:m" },
      { kind: "verdict", replyTo: ["s21"], status: "not addressed", author: "review:m" },
    ]);
  });
});

describe("reconcileOwnProblems", () => {
  const own = (ref: string, title: string, requirements: string[], author = "factory", next: Statement["next"] = "fix") =>
    ({ ref, kind: "problem", title, author, next, data: { requirements } }) as unknown as Statement;
  const fresh = (title: string, requirements: string[], author = "factory"): NewStatement => ({ kind: "problem", title, author, data: { requirements } });

  it("drops a new problem that is still true and opens no new row for it", () => {
    const { rows, closing } = reconcileOwnProblems([own("s5", "AC 3 is not met", ["AC 3"])], [fresh("AC 3 is not met", ["AC 3"])], "factory");
    expect(rows).toEqual([]);
    expect(closing).toEqual([]);
  });

  it("keeps a new problem and closes an earlier one the round no longer produces, with a factory confirmed verdict", () => {
    const { rows, closing } = reconcileOwnProblems([own("s5", "AC 3 is not met", ["AC 3"])], [fresh("AC 4 is not met", ["AC 4"])], "factory");
    expect(rows).toHaveLength(1);
    expect(closing).toMatchObject([{ kind: "verdict", replyTo: ["s5"], status: "confirmed", author: "factory" }]);
  });

  it("leaves other authors' problems and other kinds of row alone", () => {
    const review = own("s6", "AC 3 is not met", ["AC 3"], "review:m");
    const verdictRow: NewStatement = { kind: "verdict", title: "v", author: "factory" };
    const { rows, closing } = reconcileOwnProblems([review], [verdictRow, fresh("AC 3 is not met", ["AC 3"], "verify:m")], "factory");
    expect(rows).toHaveLength(2);
    expect(closing).toEqual([]);
  });
});

describe("checkStatementRows and checkWithdrawals", () => {
  const old = (ref: string, kind: string, author: string): Statement => ({ ref, kind, author, replaces: [], replyTo: [] }) as unknown as Statement;
  const existing = [
    old("s1", "should", "factory"),
    old("s2", "problem", "review:modelA"),
    old("s3", "problem", "verify:m"),
    old("s4", "choice", "review:modelA"),
    old("s5", "problem", "factory"),
    old("s6", "verdict", "verify:m"),
  ];
  const row = (kind: string, author: string, replaces: string[], over: Partial<NewStatement> = {}): NewStatement => ({ kind, title: `${kind} by ${author}`, author, replaces, ...over }) as NewStatement;
  const check = (r: NewStatement, listed?: string[]) => checkStatementRows([r], existing, listed ? { listed: new Set(listed) } : {});

  it("keeps rows with no replaces untouched", () => {
    const r = row("problem", "review:m", []);
    expect(checkStatementRows([r], existing)).toEqual({ rows: [r], refused: [] });
  });

  it.each([
    ["a problem by the same role, whichever model", row("problem", "review:modelB", ["s2"])],
    ["a choice by the same role", row("choice", "review:modelB", ["s4"])],
    ["a problem by another role, when the operator replaces it", row("problem", "operator", ["s3"])],
    ["a should, when the operator replaces it", row("should", "operator", ["s1"])],
    ["a choice by another role, when the operator replaces it", row("choice", "operator", ["s4"])],
  ])("accepts %s", (_name, r) => {
    expect(check(r).refused).toEqual([]);
    expect(check(r).rows).toEqual([r]);
  });

  it.each([
    ["a problem written by verify, replaced by review", row("problem", "review:m", ["s3"]), "another role"],
    ["a problem written by factory, replaced by review", row("problem", "review:m", ["s5"]), "another role"],
    ["a should, replaced by review", row("should", "review:m", ["s1"]), "only the operator"],
    ["a should, replaced by factory", row("should", "factory", ["s1"]), "only the operator"],
    ["a problem replaced by a choice", row("choice", "review:m", ["s2"]), "not of the same kind"],
    ["a mix of kinds", row("problem", "review:m", ["s2", "s4"]), "not of the same kind"],
    ["an unknown ref", row("problem", "review:m", ["s99"]), "s99 is not a statement of this run"],
    ["a verdict carrying replaces", row("verdict", "review:m", ["s2"]), "only a should, problem or choice"],
    ["a note carrying replaces", row("note", "operator", ["s2"]), "only a should, problem or choice"],
  ])("refuses %s", (_name, r, reason) => {
    const result = check(r);
    expect(result.rows).toEqual([]);
    expect(result.refused[0]!.reason).toContain(reason);
  });

  it("refuses a ref the step was not shown, when the caller lists them", () => {
    expect(check(row("problem", "review:m", ["s2"]), ["s4"]).refused[0]!.reason).toContain("was not listed");
    expect(check(row("problem", "review:m", ["s2"]), ["s2"]).refused).toEqual([]);
  });

  it("refuses a statement that names what it replies to, or itself, in replaces", () => {
    const reply = row("problem", "review:m", ["s2"], { replyTo: ["s2"] });
    expect(check(reply).refused[0]!.reason).toContain("a reply never replaces what it answers");
  });

  it("drops only the refused row and keeps the others, for a split and a merge as well", () => {
    const split = [row("problem", "review:m", ["s2"], { title: "a" }), row("problem", "review:m", ["s2"], { title: "b" })];
    const merge = row("problem", "review:m", ["s2", "s2"], { title: "m" });
    const bad = row("problem", "review:m", ["s3"], { title: "bad" });
    const plain = row("problem", "review:m", [], { title: "plain" });
    const result = checkStatementRows([...split, merge, bad, plain], existing);
    expect(result.rows.map((r) => r.title)).toEqual(["a", "b", "m", "plain"]);
    expect(result.refused.map((r) => r.row.title)).toEqual(["bad"]);
  });

  const withdraw = (author: string, target: string): NewStatement => ({ kind: "verdict", title: "w", author, status: "withdrawn", replyTo: [target] }) as NewStatement;
  it("accepts a withdrawal by the author's role, and by the operator on any statement including a should", () => {
    for (const w of [withdraw("review:other", "s2"), withdraw("operator", "s3"), withdraw("operator", "s1"), withdraw("operator", "s4")]) {
      expect(checkWithdrawals([w], existing).rows).toEqual([w]);
    }
  });

  it("refuses a withdrawal by another role, of a should by a non-operator, of an unknown or unlisted ref and one with no target", () => {
    expect(checkWithdrawals([withdraw("review:m", "s3")], existing).refused[0]!.reason).toContain("only its author or the operator");
    expect(checkWithdrawals([withdraw("factory", "s1")], existing).refused[0]!.reason).toContain("only the operator");
    expect(checkWithdrawals([withdraw("review:m", "s99")], existing).refused[0]!.reason).toContain("not a statement");
    expect(checkWithdrawals([withdraw("review:m", "s2")], existing, new Set(["s4"])).refused[0]!.reason).toContain("not listed");
    expect(checkWithdrawals([{ ...withdraw("review:m", "s2"), replyTo: [] }], existing).refused[0]!.reason).toContain("must reply");
    expect(checkWithdrawals([withdraw("review:m", "s6")], existing).refused[0]!.reason).toContain("cannot be withdrawn");
  });

  it("leaves other verdicts alone", () => {
    const v = { kind: "verdict", title: "v", author: "review:m", status: "confirmed", replyTo: ["s3"] } as NewStatement;
    expect(checkWithdrawals([v], existing).rows).toEqual([v]);
  });
});

describe("reviewVerdictRows with withdrawals, reviewRows with replaces and shouldRefsOf with replacements", () => {
  const existing = [
    { ref: "s20", kind: "problem", author: "review:m" },
    { ref: "s21", kind: "problem", author: "verify:m" },
  ] as unknown as Statement[];

  it("accepts a withdrawal of the review's own problem and refuses one on a verify problem, keeping the other verdicts", () => {
    const { rows, refused } = reviewVerdictRows(
      [
        { id: "s20", status: "withdrawn", note: "mine, mistaken" },
        { id: "s21", status: "withdrawn", note: "not mine" },
        { id: "s21", status: "not addressed", note: "still there" },
      ],
      new Set(["s20", "s21"]),
      "review:m",
      existing,
    );
    expect(rows.map((r) => `${r.replyTo![0]}:${r.status}`)).toEqual(["s20:withdrawn", "s21:not addressed"]);
    expect(refused).toHaveLength(1);
    expect(refused[0]!.reason).toContain("s21");
  });

  it("copies replaces from a review problem and decision onto the row, and leaves it off when the report has none", () => {
    const base = run37Review.problems[0]!;
    const rows = reviewRows(
      { problems: [{ ...base, replaces: ["s20"] }, base], decisions: [{ ...run37Review.decisions[0]!, replaces: ["s21", "s22"] }, run37Review.decisions[1]!] },
      refs,
      "review:m",
    );
    expect(rows.map((r) => r.replaces)).toEqual([["s20"], undefined, ["s21", "s22"], undefined]);
  });

  it("leaves a replaced or withdrawn should out of the lookup, so a row about AC 1 points at the live one", () => {
    const s = (ref: string, number: number, replaces: string[] = []): Statement => ({ ref, kind: "should", round: 1, replaces, replyTo: [], status: null, data: { source: "ac", number } }) as unknown as Statement;
    const all = [s("s1", 1), s("s2", 1, ["s1"]), s("s3", 2)];
    const verdict = { ref: "s4", kind: "verdict", round: 2, replaces: [], replyTo: ["s3"], status: "withdrawn" } as unknown as Statement;
    const lookup = shouldRefsOf(all, replacementIndex([...all, verdict]));
    expect(lookup.item("ac", 1)).toBe("s2");
    expect(lookup.item("ac", 2)).toBeUndefined();
    expect(shouldRefsOf(all).item("ac", 1)).toBe("s2");
  });
});

describe("review problem next", () => {
  const base = { group: "wrong or missing" };
  it("stores the reviewer's next, nobody as none, and later whenever checkAfterMerge is set", () => {
    expect(reviewProblemNext({ ...base, next: "operator" })).toBe("operator");
    expect(reviewProblemNext({ ...base, next: "verify" })).toBe("verify");
    expect(reviewProblemNext({ ...base, next: "nobody" })).toBeNull();
    expect(reviewProblemNext({ ...base, next: "fix", checkAfterMerge: "after release" })).toBe("later");
  });

  it("falls back to the group for a review stored before next existed", () => {
    expect(reviewProblemNext(base)).toBe("fix");
    expect(reviewProblemNext({ group: "unobserved or weakly checked" })).toBe("verify");
    expect(reviewProblemNext({ ...base, checkAfterMerge: "after release" })).toBe("later");
  });

  it("writes the reviewer's next on the row, and a problem for after merge as yellow", () => {
    const problem = { title: "t", severity: "red" as const, group: "wrong or missing" as const, next: "operator" as const, requirements: [], expected: "", actual: "a", comments: "", proposedFix: "f" };
    const rows = reviewRows({ problems: [problem, { ...problem, next: "fix", checkAfterMerge: "after release" }], decisions: [] }, refs, "review:m");
    expect(rows.map((r) => [r.next, r.severity])).toEqual([["operator", "red"], ["later", "yellow"]]);
  });
});

describe("fixVerdictRows and factoryFixNoteRow", () => {
  const given = new Set(["s4", "s5"]);
  it("keeps verdicts on listed ids, drops unlisted ids and declines with no reason", () => {
    const { rows, unlisted, noReason } = fixVerdictRows(
      [
        { id: "s4", status: "addressed", note: " done " },
        { id: "s5", status: "declined", note: "  " },
        { id: "s9", status: "addressed", note: "x" },
        { id: "s5", status: "declined", note: "intended" },
      ],
      given,
      "fix:m",
    );
    expect(rows).toMatchObject([
      { kind: "verdict", title: "Reply to s4: addressed", body: "done", replyTo: ["s4"], status: "addressed", author: "fix:m" },
      { replyTo: ["s5"], status: "declined", body: "intended" },
    ]);
    expect(unlisted).toEqual(["s9"]);
    expect(noReason).toEqual(["s5"]);
  });

  it("writes a factory note addressed to fix for a round factory starts", () => {
    expect(factoryFixNoteRow("verify", "Test command: x")).toMatchObject({ kind: "note", author: "factory", next: "fix", body: "Test command: x", data: { source: "verify" } });
  });
});

describe("plan step shoulds", () => {
  const plan = {
    scenarios: [
      { name: "A", spec: "sa", steps: ["open", "close"] },
      { name: "B", spec: "sb", steps: ["edge one", "edge two", "edge three"] },
    ],
  };
  const rows = planStepShouldRows(plan, 7);
  const stepShoulds = planStepShoulds(stored(rows));

  it("writes one should per scenario step in plan order, titled with the scenario and step number", () => {
    expect(rows.map((r) => r.title)).toEqual(["A, step 1: open", "A, step 2: close", "B, step 1: edge one", "B, step 2: edge two", "B, step 3: edge three"]);
    expect(rows[2]).toMatchObject({ kind: "should", author: "factory", data: { scenario: "B", spec: "sb", step: 1, text: "edge one", planStepId: 7 } });
  });

  it("is not read as a task should or a factory should", () => {
    const lookup = shouldRefsOf([...shoulds, ...stored(rows).map((r, i) => ({ ...r, ref: `p${i}` }))]);
    expect(lookup.item("ac", 1)).toBe("s1");
    expect(lookup.factory("p0")).toBeUndefined();
    expect(lookup.named("A, step 1: open")).toBeUndefined();
  });

  it("returns only the steps of the newest plan step", () => {
    const older = stored(planStepShouldRows({ scenarios: [{ name: "Old", spec: "o", steps: ["x"] }] }, 3)).map((r) => ({ ...r, ref: "old" }));
    expect(planStepShoulds([...older, ...stored(rows)]).map((s) => s.scenario)).toEqual(["A", "A", "B", "B", "B"]);
  });

  const reportWith = (stepVerdicts: VerifyReport["stepVerdicts"]): VerifyReport => ({ ...run37Report, walkthrough: [], stepVerdicts });
  const [a1, a2, b1, b2, b3] = stepShoulds.map((s) => s.ref);

  it("writes one verdict per plan step replying to its should, with a missing step not reported", () => {
    const report = reportWith([
      { should: b1!, caption: "", notObserved: "edge one frame" },
      { should: a1!, frame: "f/a.png", caption: "the page" },
      { should: b2!, frame: "f/b.png", caption: "edge two" },
      { should: a2!, frame: "f/c.png", caption: "closed" },
    ]);
    const steps = verifyRows(report, refs, AUTHOR, stepShoulds).filter((r) => r.data && "scenario" in (r.data as object));
    expect(steps.map((r) => [r.replyTo, r.status])).toEqual([
      [[a1], "pass"],
      [[a2], "pass"],
      [[b1], "not reported"],
      [[b2], "pass"],
      [[b3], "not reported"],
    ]);
    expect(steps[4]).toMatchObject({ body: NOT_REPORTED_STEP_TEXT, data: { scenario: "B", step: 3, text: "edge three", notObserved: NOT_REPORTED_STEP_TEXT } });
  });

  it("drops a verdict for an unknown id and keeps the first of two for one id, logging both", () => {
    const log: string[] = [];
    const report = reportWith([
      { should: "s999", caption: "x", notObserved: "n" },
      { should: a1!, frame: "first.png", caption: "first" },
      { should: a1!, frame: "second.png", caption: "second" },
    ]);
    const found = stepVerdictsInPlanOrder(report, stepShoulds, (m) => log.push(m));
    expect(found[0]).toMatchObject({ frame: "first.png", caption: "first" });
    expect(found).toHaveLength(5);
    expect(log).toHaveLength(2);
    expect(log[0]).toContain("s999");
  });

  it("builds the walkthrough in plan order, one step per plan step, and leaves the report's own walkthrough out", () => {
    const report = { ...reportWith([{ should: a2!, frame: "f/c.png", caption: "closed" }]), walkthrough: [{ scenario: "Z", spec: "z", steps: [{ step: "stray", caption: "c", notObserved: "n" }] }] };
    const walk = walkthroughFromStepVerdicts(report, stepShoulds);
    expect(walk.map((s) => [s.scenario, s.steps.length])).toEqual([["A", 2], ["B", 3]]);
    expect(walk[0]!.steps[0]).toEqual({ step: "open", caption: "", notObserved: NOT_REPORTED_STEP_TEXT });
    expect(walk[0]!.steps[1]).toEqual({ step: "close", caption: "closed", frame: "f/c.png" });
    expect(verifyRows(report, refs, AUTHOR, stepShoulds).some((r) => r.title.includes("stray"))).toBe(false);
  });
});
