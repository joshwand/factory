import type { BacklogAdapter, Project, SubtaskCascade } from "@factory/core";
import { describe, expect, it, vi } from "vitest";
import type { Logger } from "./logger.js";
import { runSubtaskCascade } from "./subtask-cascade.js";

const project = { id: 1, mainPath: "/p/a", slug: "a" } as Project;
const cascade: SubtaskCascade = { parentId: "TASK-P", taskIds: ["TASK-P.1", "TASK-P.2"], assignee: "@factory", readyStatus: "Up Next", leaveAloneStatuses: ["Done", "In Progress", "Pending Review"], baseBranch: "main" };

function fakes(failOn?: string, current: Record<string, { assignees: string[]; status: string }> = {}) {
  const calls: string[] = [];
  const adapter = {
    getTask: vi.fn(async (id: string) => current[id] ?? { assignees: [], status: "To Do" }),
    setAssignees: vi.fn(async (id: string, assignees: readonly string[]) => {
      calls.push(`assign ${id} ${assignees.join(",")}`);
      if (id === failOn) throw new Error("write failed");
      return { status: "applied" as const };
    }),
    setStatus: vi.fn(async (id: string, status: string) => {
      calls.push(`status ${id} ${status}`);
      return { status: "applied" as const };
    }),
  } as unknown as BacklogAdapter;
  const log: Logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const backlogFor = vi.fn(() => adapter);
  return { calls, log, backlogFor };
}

describe("runSubtaskCascade", () => {
  it("assigns then moves each subtask to the ready status through the project's adapter", async () => {
    const { calls, log, backlogFor } = fakes();
    await runSubtaskCascade({ project, cascade, backlogFor, log });
    expect(backlogFor).toHaveBeenCalledWith("/p/a", "main");
    expect(calls).toEqual([
      "assign TASK-P.1 @factory",
      "status TASK-P.1 Up Next",
      "assign TASK-P.2 @factory",
      "status TASK-P.2 Up Next",
    ]);
  });

  it("logs a failed write, skips that subtask's move, still handles the others and does not throw", async () => {
    const { calls, log, backlogFor } = fakes("TASK-P.1");
    await expect(runSubtaskCascade({ project, cascade, backlogFor, log })).resolves.toBeUndefined();
    expect(calls).toEqual(["assign TASK-P.1 @factory", "assign TASK-P.2 @factory", "status TASK-P.2 Up Next"]);
    expect(log.warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ project: "a", parentId: "TASK-P", taskId: "TASK-P.1", error: "write failed" }));
  });

  it("skips a subtask that got another assignee or moved on since the plan was made", async () => {
    const { calls, log, backlogFor } = fakes(undefined, {
      "TASK-P.1": { assignees: ["@someone"], status: "To Do" },
      "TASK-P.2": { assignees: [], status: "In Progress" },
    });
    await runSubtaskCascade({ project, cascade, backlogFor, log });
    expect(calls).toEqual([]);
  });
});
