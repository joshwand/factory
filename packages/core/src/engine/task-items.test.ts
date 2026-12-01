import { describe, expect, it } from "vitest";
import { buildImplementPrompt } from "./prompt.js";
import { numberItems, taskItems } from "./task-items.js";

describe("numberItems", () => {
  it("uses backlog's index when present and the position otherwise", () => {
    expect(
      numberItems("ac", [
        { index: 3, text: "third" },
        { text: "positional" },
        { index: 7, text: "seventh" },
      ]),
    ).toEqual([
      { kind: "ac", number: 3, text: "third" },
      { kind: "ac", number: 2, text: "positional" },
      { kind: "ac", number: 7, text: "seventh" },
    ]);
  });

  it("drops empty items but keeps the numbers of the others", () => {
    expect(numberItems("dod", [{ index: 1, text: "a" }, { index: 2, text: "" }, { index: 3, text: "c" }])).toEqual([
      { kind: "dod", number: 1, text: "a" },
      { kind: "dod", number: 3, text: "c" },
    ]);
    expect(numberItems("dod", [{ text: "a" }, { text: "" }, { text: "c" }]).map((i) => i.number)).toEqual([1, 3]);
  });

  it("returns nothing for a missing list", () => {
    expect(numberItems("ac", undefined)).toEqual([]);
  });
});

describe("the numbers the prompt shows are the numbers the evidence step stores", () => {
  const task = {
    id: "TASK-1",
    title: "t",
    acceptanceCriteria: [
      { index: 1, text: "one" },
      { index: 2, text: "" },
      { index: 4, text: "four" },
    ],
    definitionOfDone: [{ text: "first" }, { text: "" }, { text: "third" }],
  } as never;

  it("lists the same numbers in the prompt and in taskItems", () => {
    const prompt = buildImplementPrompt(task, "/e");
    expect(prompt).toContain("## Acceptance criteria\n1. one\n4. four");
    expect(prompt).toContain("## Definition of done\n1. first\n3. third");
    expect(taskItems(task).map((i) => `${i.kind}${i.number}`)).toEqual(["ac1", "ac4", "dod1", "dod3"]);
  });
});
