import { describe, expect, it } from "vitest";
import { mergeRunPlan, runPlanEndMarker, runPlanHeading } from "./plan.js";

const section = (runId: number, body: string): string => `${runPlanHeading(runId)}\n\n${body}\n\n${runPlanEndMarker(runId)}`;

describe("mergeRunPlan", () => {
  it("gives the first run's plan a heading and an end marker, with no bare text", () => {
    expect(mergeRunPlan(null, 4, "  - check A \n")).toBe(section(4, "- check A"));
    expect(mergeRunPlan("", 4, "- check A")).toBe(section(4, "- check A"));
  });

  it("appends a new run's section after the existing text and keeps that text unchanged", () => {
    const operator = "1. Operator step\n\n### Notes\nkeep   this";
    expect(mergeRunPlan(operator, 2, "- run tests")).toBe(`${operator}\n\n${section(2, "- run tests")}`);
  });

  it("appends after earlier run sections", () => {
    const first = mergeRunPlan("operator", 1, "plan one");
    expect(mergeRunPlan(first, 2, "plan two")).toBe(`operator\n\n${section(1, "plan one")}\n\n${section(2, "plan two")}`);
  });

  it("replaces only the same run's section body", () => {
    const text = `operator intro\n\n${section(1, "old one")}\n\n${section(2, "old two")}\n\n## Operator addendum\n\nmine`;
    expect(mergeRunPlan(text, 1, "new one")).toBe(
      `operator intro\n\n${section(1, "new one")}\n\n${section(2, "old two")}\n\n## Operator addendum\n\nmine`,
    );
    expect(mergeRunPlan(text, 2, "new two")).toBe(
      `operator intro\n\n${section(1, "old one")}\n\n${section(2, "new two")}\n\n## Operator addendum\n\nmine`,
    );
  });

  it("keeps operator text between run sections and right after a section on replace", () => {
    const text = `${section(1, "old one")}\n\noperator note between\n\n${section(2, "old two")}\n\nafter all`;
    expect(mergeRunPlan(text, 1, "new one")).toBe(
      `${section(1, "new one")}\n\noperator note between\n\n${section(2, "old two")}\n\nafter all`,
    );
    expect(mergeRunPlan(text, 2, "new two")).toBe(
      `${section(1, "old one")}\n\noperator note between\n\n${section(2, "new two")}\n\nafter all`,
    );
  });

  it("keeps headings of any level inside the replaced section's body", () => {
    const text = `${runPlanHeading(3)}\n\n# Top\n## Sub\n### Checks\nold\n\n${runPlanEndMarker(3)}`;
    expect(mergeRunPlan(text, 3, "### Checks\nnew")).toBe(section(3, "### Checks\nnew"));
  });

  it("does not end a section at a comment line inside a code fence", () => {
    const body = "```bash\n# run the unit tests\npnpm test\n```";
    const text = `intro\n\n${section(7, body)}\n\ntrailer`;
    expect(mergeRunPlan(text, 7, "- new plan")).toBe(`intro\n\n${section(7, "- new plan")}\n\ntrailer`);
  });

  it("ignores a run heading inside a code fence when looking for the section", () => {
    const text = "```\n## Run 9 verification plan\n```";
    expect(mergeRunPlan(text, 9, "plan")).toBe(`${text}\n\n${section(9, "plan")}`);
  });

  it("ends a legacy section without an end marker at the next run heading, ignoring fenced ones", () => {
    const legacy = "operator\n\n## Run 1 verification plan\n\n```\n## Run 2 verification plan\n# x\n```\n\n## Run 2 verification plan\n\nold two";
    expect(mergeRunPlan(legacy, 1, "new one")).toBe(`operator\n\n${section(1, "new one")}\n\n## Run 2 verification plan\n\nold two`);
  });

  it("replaces a legacy section that runs to the end of the text", () => {
    expect(mergeRunPlan("op\n\n## Run 1 verification plan\n\nold\n", 1, "new")).toBe(`op\n\n${section(1, "new")}`);
  });

  it("handles CRLF line endings and keeps the text after the marker", () => {
    const text = `intro\r\n\r\n${runPlanHeading(1)}\r\n\r\n# old comment\r\n\r\n${runPlanEndMarker(1)}\r\n\r\noperator tail\r\n`;
    expect(mergeRunPlan(text, 1, "new")).toBe(`intro\r\n\r\n${section(1, "new")}\r\n\r\noperator tail\r\n`);
  });

  it("finds a CRLF legacy section", () => {
    const text = `${runPlanHeading(1)}\r\n\r\nold\r\n\r\n${runPlanHeading(2)}\r\n\r\ntwo`;
    expect(mergeRunPlan(text, 1, "new")).toBe(`${section(1, "new")}\n\n${runPlanHeading(2)}\r\n\r\ntwo`);
  });

  it("does not match a longer run id", () => {
    const text = section(12, "twelve");
    expect(mergeRunPlan(text, 1, "one")).toBe(`${text}\n\n${section(1, "one")}`);
  });

  it("records a plan that is a substring of the existing plan", () => {
    expect(mergeRunPlan("intro\n\n- Run tests", 5, "- Run tests")).toBe(`intro\n\n- Run tests\n\n${section(5, "- Run tests")}`);
  });
});
