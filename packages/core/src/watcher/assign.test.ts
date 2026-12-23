import { describe, expect, it } from "vitest";
import { ASSIGN_REFUSAL, planAssignment } from "./assign.js";
import type { TriggerRule } from "./trigger.js";

const rule: TriggerRule = { assignee: "@bot", readyStatus: "Ready", activeStatus: "Doing", doneStatus: "Finished" };

describe("planAssignment", () => {
  it("adds the trigger assignee after the others and moves the task to ready", () => {
    expect(planAssignment(rule, { status: "Backlog", assignees: ["@ann"] }, false)).toEqual({
      ok: true,
      assignees: ["@ann", "@bot"],
      status: "Ready",
    });
  });
  it("leaves the status alone when the task is already ready", () => {
    expect(planAssignment(rule, { status: "Ready", assignees: [] }, false)).toEqual({ ok: true, assignees: ["@bot"], status: undefined });
  });
  it("accepts an active task with no open run", () => {
    expect(planAssignment(rule, { status: "Doing", assignees: [] }, false)).toMatchObject({ ok: true, status: "Ready" });
  });
  it("refuses a done task, an assigned task and a task with an open run", () => {
    expect(planAssignment(rule, { status: "Finished", assignees: [] }, false)).toEqual({ ok: false, refusal: ASSIGN_REFUSAL.done });
    expect(planAssignment(rule, { status: "Backlog", assignees: ["@bot"] }, false)).toEqual({ ok: false, refusal: ASSIGN_REFUSAL.alreadyAssigned });
    expect(planAssignment(rule, { status: "Backlog", assignees: [] }, true)).toEqual({ ok: false, refusal: ASSIGN_REFUSAL.openRun });
  });
});
