import { describe, expect, it } from "vitest";
import { isAssignedToFactory } from "./assignee.js";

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
