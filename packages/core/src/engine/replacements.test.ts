import { describe, expect, it } from "vitest";
import type { Statement } from "../store/store.js";
import { earliestRefs, isClosedByChange, latestRefs, replacementIndex, resolveAbout, statementHistory } from "./replacements.js";

/** A statement with the fields the replacement code reads; the ref is given. */
const row = (ref: string, kind: string, round: number, over: Partial<Statement> = {}): Statement =>
  ({ id: Number(ref.slice(1)), runId: 1, ref, kind, title: ref, body: "", about: [], replyTo: [], replaces: [], next: null, status: null, severity: null, proof: [], data: null, author: "review:m", stepId: null, ordinal: 1, round, at: 0, ...over }) as Statement;
const withdrawal = (ref: string, target: string, round: number, author = "review:m"): Statement => row(ref, "verdict", round, { replyTo: [target], status: "withdrawn", author });

describe("replacementIndex and the walks", () => {
  const chain = [row("s1", "problem", 1), row("s2", "problem", 2, { replaces: ["s1"] }), row("s3", "problem", 3, { replaces: ["s2"] })];

  it("follows a chain forward to the last statement and backward to the first", () => {
    const index = replacementIndex(chain);
    expect(latestRefs(index, "s1")).toEqual(["s3"]);
    expect(earliestRefs(index, "s3")).toEqual(["s1"]);
    expect(latestRefs(index, "s3")).toEqual(["s3"]);
  });

  it("gives several live refs for a split and several originals for a merge", () => {
    const split = replacementIndex([row("s1", "problem", 1), row("s2", "problem", 2, { replaces: ["s1"] }), row("s3", "problem", 2, { replaces: ["s1"] })]);
    expect(latestRefs(split, "s1")).toEqual(["s2", "s3"]);
    const merge = replacementIndex([row("s1", "problem", 1), row("s2", "problem", 1), row("s3", "problem", 2, { replaces: ["s1", "s2"] })]);
    expect(earliestRefs(merge, "s3")).toEqual(["s1", "s2"]);
    expect(latestRefs(merge, "s2")).toEqual(["s3"]);
  });

  it("only counts changes written up to the round asked for", () => {
    const index = replacementIndex(chain, 2);
    expect(latestRefs(index, "s1")).toEqual(["s2"]);
    expect(isClosedByChange("s1", index, 1)).toBe(false);
    expect(isClosedByChange("s1", index, 2)).toBe(true);
  });

  it("treats a withdrawn statement as closed, with no live statement", () => {
    const index = replacementIndex([row("s1", "problem", 1), withdrawal("s2", "s1", 2)]);
    expect(latestRefs(index, "s1")).toEqual([]);
    expect(isClosedByChange("s1", index, 2)).toBe(true);
    expect(index.withdrawn.get("s1")).toEqual({ byRef: "s2", round: 2 });
  });
});

describe("resolveAbout", () => {
  const index = replacementIndex([row("s1", "should", 1), row("s2", "should", 2, { replaces: ["s1"] }), row("s3", "should", 3, { replaces: ["s2"] }), row("s4", "problem", 1), row("s5", "problem", 2, { replaces: ["s4"] }), row("s6", "problem", 2, { replaces: ["s4"] })]);

  it("points a reference to a replaced statement at its replacement", () => {
    expect(resolveAbout([{ type: "statement", ref: "s2" }], index)).toEqual([{ type: "statement", ref: "s3" }]);
  });
  it("follows a chain to the last statement", () => {
    expect(resolveAbout([{ type: "statement", ref: "s1" }], index)).toEqual([{ type: "statement", ref: "s3" }]);
  });
  it("points at every statement of a split", () => {
    expect(resolveAbout([{ type: "statement", ref: "s4" }], index)).toEqual([{ type: "statement", ref: "s5" }, { type: "statement", ref: "s6" }]);
  });
  it("leaves other kinds of reference and unchanged statements alone", () => {
    const about = [{ type: "statement", ref: "s9" }, { type: "file", path: "a.ts" }] as never;
    expect(resolveAbout(about, index)).toEqual(about);
  });
});

describe("statementHistory", () => {
  const rows = [
    row("s1", "should", 1),
    row("s2", "should", 2, { replaces: ["s1"], author: "operator" }),
    row("s3", "problem", 1),
    row("s4", "problem", 2, { replaces: ["s3"] }),
    row("s5", "problem", 2, { replaces: ["s3"] }),
    row("s6", "problem", 1),
    row("s7", "problem", 1),
    row("s8", "problem", 3, { replaces: ["s6", "s7"] }),
    row("s9", "problem", 1),
    withdrawal("s10", "s9", 3),
    row("s11", "verdict", 1),
  ];
  const by = (ref: string) => statementHistory(rows).find((e) => e.ref === ref)!;

  it("shows a replaced should and its replacement in both directions; a should counts from the round after the change", () => {
    expect(by("s1")).toMatchObject({ change: "replaced", effectiveRefs: ["s2"], changeRound: 2, effectiveFromRound: 3, originalRefs: ["s1"] });
    expect(by("s2")).toMatchObject({ change: null, predecessorRefs: ["s1"], originalRefs: ["s1"], effectiveRefs: ["s2"], effectiveFromRound: null });
  });

  it("shows a split: the old problem points at both new ones, which both point back, and the change counts from its own round", () => {
    expect(by("s3")).toMatchObject({ change: "replaced", effectiveRefs: ["s4", "s5"], effectiveFromRound: 2 });
    expect(by("s4")).toMatchObject({ predecessorRefs: ["s3"], originalRefs: ["s3"] });
    expect(by("s5")).toMatchObject({ predecessorRefs: ["s3"] });
  });

  it("shows a merge: the new problem names both originals", () => {
    expect(by("s8")).toMatchObject({ predecessorRefs: ["s6", "s7"], originalRefs: ["s6", "s7"] });
    expect(by("s6").effectiveRefs).toEqual(["s8"]);
    expect(by("s7").effectiveRefs).toEqual(["s8"]);
  });

  it("shows a withdrawal with no effective statement", () => {
    expect(by("s9")).toMatchObject({ change: "withdrawn", effectiveRefs: [], changeRound: 3, effectiveFromRound: 3 });
  });

  it("covers only shoulds, problems and choices", () => {
    expect(statementHistory(rows).map((e) => e.ref)).not.toContain("s11");
  });

  it("leaves the original rows as they were, and an earlier round shows the state a prompt of that round saw", () => {
    const before = JSON.stringify(rows);
    const early = statementHistory(rows, 1);
    expect(early.map((e) => e.ref)).toEqual(["s1", "s3", "s6", "s7", "s9"]);
    expect(early.every((e) => e.change === null && e.effectiveRefs.length === 1)).toBe(true);
    expect(JSON.stringify(rows)).toBe(before);
  });

  it("is empty for a run with no statements", () => {
    expect(statementHistory([])).toEqual([]);
  });
});
