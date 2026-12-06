import { describe, expect, it } from "vitest";
import { resolveTargetBranch, type TaskReader } from "./target-branch.js";

const OPT_OUT = "no-feature-branch";

function resolve(tasks: Record<string, { parentTaskId?: string; labels?: string[] }>, taskId: string, optOutLabel = OPT_OUT) {
  const getTask: TaskReader = async (id) => {
    const task = tasks[id];
    if (!task) throw new Error(`no task ${id}`);
    return { parentTaskId: task.parentTaskId, labels: task.labels ?? [] };
  };
  return resolveTargetBranch({ taskId, baseBranch: "main", optOutLabel, getTask });
}

describe("resolveTargetBranch", () => {
  it("targets base for a task without a parent", async () => {
    expect(await resolve({ "TASK-1": {} }, "TASK-1")).toBe("main");
  });

  it("targets feature/<parent id> for a subtask, with the id as Backlog writes it", async () => {
    expect(await resolve({ "TASK-71": {}, "TASK-71.1": { parentTaskId: "TASK-71" } }, "TASK-71.1")).toBe("feature/TASK-71");
  });

  it("targets the feature branch of the direct parent for a nested subtask, and the parent's own target is the one above it", async () => {
    const tasks = {
      "TASK-71": {},
      "TASK-71.2": { parentTaskId: "TASK-71" },
      "TASK-71.2.1": { parentTaskId: "TASK-71.2" },
    };
    expect(await resolve(tasks, "TASK-71.2.1")).toBe("feature/TASK-71.2");
    expect(await resolve(tasks, "TASK-71.2")).toBe("feature/TASK-71");
  });

  it("targets base when the parent carries the opt-out label", async () => {
    expect(await resolve({ P: { labels: [OPT_OUT] }, C: { parentTaskId: "P" } }, "C")).toBe("main");
  });

  it("matches the opt-out label exactly and case-sensitively", async () => {
    const tasks = { P: { labels: ["No-Feature-Branch", "no-feature-branch-x"] }, C: { parentTaskId: "P" } };
    expect(await resolve(tasks, "C")).toBe("feature/P");
    expect(await resolve({ P: { labels: ["solo"] }, C: { parentTaskId: "P" } }, "C", "solo")).toBe("main");
  });

  it("ignores the label on the subtask itself", async () => {
    expect(await resolve({ P: {}, C: { parentTaskId: "P", labels: [OPT_OUT] } }, "C")).toBe("feature/P");
  });
});
