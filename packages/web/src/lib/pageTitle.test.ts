import { describe, expect, it } from "vitest";
import { task } from "./fixtures.js";
import { pageTitle } from "./pageTitle.js";
import { emptyState } from "./state.js";

const withTasks = (...tasks: ReturnType<typeof task>[]) => ({ ...emptyState, tasks: { alpha: tasks } });

describe("pageTitle", () => {
  it("titles the board with and without a project", () => {
    expect(pageTitle({ page: "board" }, emptyState)).toBe("Board · factory");
    expect(pageTitle({ page: "board", project: "alpha" }, emptyState)).toBe("alpha board · factory");
  });
  it("titles the runs view with and without a project", () => {
    expect(pageTitle({ page: "runs" }, emptyState)).toBe("Runs · factory");
    expect(pageTitle({ page: "runs", project: "alpha" }, emptyState)).toBe("alpha runs · factory");
  });
  it("includes the task title when loaded", () => {
    const state = withTasks(task({ taskId: "TASK-5", title: "Fix it" }));
    expect(pageTitle({ page: "task", project: "alpha", taskId: "TASK-5" }, state)).toBe("TASK-5 Fix it · alpha · factory");
  });
  it("falls back to the task id when the title is unknown", () => {
    expect(pageTitle({ page: "task", project: "alpha", taskId: "TASK-5" }, emptyState)).toBe("TASK-5 · alpha · factory");
    expect(pageTitle({ page: "task", project: "alpha", taskId: "TASK-9" }, withTasks(task()))).toBe("TASK-9 · alpha · factory");
  });
  it("titles the not-found page", () => {
    expect(pageTitle({ page: "not-found", path: "/x" }, emptyState)).toBe("Not found · factory");
  });
  it("passes special characters through unescaped", () => {
    const state = withTasks(task({ taskId: "TASK-5", title: `<b>&"it's"</b>` }));
    expect(pageTitle({ page: "task", project: "alpha", taskId: "TASK-5" }, state)).toBe(`TASK-5 <b>&"it's"</b> · alpha · factory`);
  });
});
