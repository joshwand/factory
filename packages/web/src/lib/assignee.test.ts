import { describe, expect, it } from "vitest";
import { canAssignToFactory, isAssignedToFactory } from "./assignee.js";

describe("isAssignedToFactory", () => {
  it("matches @factory alone or among others", () => {
    expect(isAssignedToFactory(["@factory"])).toBe(true);
    expect(isAssignedToFactory(["@alice", "@factory"])).toBe(true);
  });

  it("does not match empty, other, or differently cased assignees", () => {
    expect(isAssignedToFactory([])).toBe(false);
    expect(isAssignedToFactory(["@alice"])).toBe(false);
    expect(isAssignedToFactory(["@Factory"])).toBe(false);
    expect(isAssignedToFactory(["factory"])).toBe(false);
  });
});

describe("canAssignToFactory", () => {
  const base = { status: "To Do", assignees: [] as string[], doneStatus: "Done", hasOpenRun: false };
  it("allows a not-done, unassigned task with no open run, with other assignees too", () => {
    expect(canAssignToFactory(base)).toBe(true);
    expect(canAssignToFactory({ ...base, assignees: ["@alice"] })).toBe(true);
    expect(canAssignToFactory({ ...base, status: "In Progress" })).toBe(true);
  });
  it.each([
    ["a done task", { status: "Done" }],
    ["an assigned task", { assignees: ["@factory"] }],
    ["a task with an open run", { hasOpenRun: true }],
  ])("refuses %s", (_name, change) => {
    expect(canAssignToFactory({ ...base, ...change })).toBe(false);
  });
});
