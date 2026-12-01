import { describe, expect, it } from "vitest";
import { mergeRunPlan, runPlanHeading } from "./plan.js";

describe("mergeRunPlan", () => {
  it("gives the first run's plan a heading, with no bare text", () => {
    expect(mergeRunPlan(null, 4, "  - check A \n")).toBe(`${runPlanHeading(4)}\n\n- check A`);
    expect(mergeRunPlan("", 4, "- check A")).toBe(`${runPlanHeading(4)}\n\n- check A`);
  });

  it("appends a new run's section after the existing text and keeps that text unchanged", () => {
    const operator = "1. Operator step\n\n### Notes\nkeep   this";
    expect(mergeRunPlan(operator, 2, "- run tests")).toBe(`${operator}\n\n## Run 2 verification plan\n\n- run tests`);
  });

  it("appends after earlier run sections", () => {
    const first = mergeRunPlan("operator", 1, "plan one");
    expect(mergeRunPlan(first, 2, "plan two")).toBe(
      "operator\n\n## Run 1 verification plan\n\nplan one\n\n## Run 2 verification plan\n\nplan two",
    );
  });

  it("replaces only the same run's section body", () => {
    const text = "operator intro\n\n## Run 1 verification plan\n\nold one\n\n## Run 2 verification plan\n\nold two\n\n## Operator addendum\n\nmine";
    expect(mergeRunPlan(text, 1, "new one")).toBe(
      "operator intro\n\n## Run 1 verification plan\n\nnew one\n\n## Run 2 verification plan\n\nold two\n\n## Operator addendum\n\nmine",
    );
    expect(mergeRunPlan(text, 2, "new two")).toBe(
      "operator intro\n\n## Run 1 verification plan\n\nold one\n\n## Run 2 verification plan\n\nnew two\n\n## Operator addendum\n\nmine",
    );
  });

  it("keeps deeper headings inside the replaced section's body", () => {
    const text = "## Run 3 verification plan\n\n### Checks\nold";
    expect(mergeRunPlan(text, 3, "### Checks\nnew")).toBe("## Run 3 verification plan\n\n### Checks\nnew");
  });

  it("does not match a longer run id", () => {
    const text = "## Run 12 verification plan\n\ntwelve";
    expect(mergeRunPlan(text, 1, "one")).toBe(`${text}\n\n## Run 1 verification plan\n\none`);
  });

  it("records a plan that is a substring of the existing plan", () => {
    expect(mergeRunPlan("intro\n\n- Run tests", 5, "- Run tests")).toBe(
      "intro\n\n- Run tests\n\n## Run 5 verification plan\n\n- Run tests",
    );
  });
});
