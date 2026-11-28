import { describe, expect, it } from "vitest";
import { taskDetailSchema } from "./schemas.js";

const BASE = { id: "TASK-1", title: "T", status: "To Do" };

describe("taskDetailSchema", () => {
  it("parses definition of done, acceptance criteria and references from task view output", () => {
    const task = taskDetailSchema.parse({
      ...BASE,
      acceptanceCriteria: [{ index: 1, text: "It works", checked: false }],
      definitionOfDone: [{ index: 1, text: "Tests pass", checked: true }],
      references: ["docs/design.md", "https://example.com"],
      somethingNew: 1,
    });
    expect(task.definitionOfDone).toEqual([{ index: 1, text: "Tests pass", checked: true }]);
    expect(task.acceptanceCriteria[0]!.text).toBe("It works");
    expect(task.references).toEqual(["docs/design.md", "https://example.com"]);
    expect((task as Record<string, unknown>).somethingNew).toBe(1);
  });

  it("defaults the new fields to empty arrays when absent", () => {
    const task = taskDetailSchema.parse(BASE);
    expect(task.definitionOfDone).toEqual([]);
    expect(task.acceptanceCriteria).toEqual([]);
    expect(task.references).toEqual([]);
  });
});
