import type { BacklogAdapter, Project, SubtaskCascade } from "@factory/core";
import { describe, expect, it, vi } from "vitest";
import type { Logger } from "./logger.js";
import { runSubtaskCascade } from "./subtask-cascade.js";

const project = { id: 1, mainPath: "/p/a", slug: "a" } as Project;
const cascade: SubtaskCascade = { parentId: "TASK-P", taskIds: ["TASK-P.1", "TASK-P.2"], assignee: "@factory", readyStatus: "Up Next", leaveAloneStatuses: ["Done", "In Progress", "Pending Review"], baseBranch: "main" };

function fakes(failOn?: string) {
  const calls: string[] = [];
  const adapter = {
    queueSubtask: vi.fn(async (id: string, o: { assignee: string; readyStatus: string; leaveAloneStatuses: readonly string[] }) => {
      calls.push(`queue ${id} ${o.assignee} ${o.readyStatus} ${o.leaveAloneStatuses.join("|")}`);
      if (id === failOn) throw new Error("write failed");
      return { status: "held" as const };
    }),
  } as unknown as BacklogAdapter;
  const log: Logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const backlogFor = vi.fn(() => adapter);
  return { calls, log, backlogFor };
}

describe("runSubtaskCascade", () => {
  it("queues each subtask through the project's adapter, also when the write is held", async () => {
    const { calls, log, backlogFor } = fakes();
    await runSubtaskCascade({ project, cascade, backlogFor, log });
    expect(backlogFor).toHaveBeenCalledWith("/p/a", "main");
    expect(calls).toEqual([
      "queue TASK-P.1 @factory Up Next Done|In Progress|Pending Review",
      "queue TASK-P.2 @factory Up Next Done|In Progress|Pending Review",
    ]);
  });

  it("logs a failed write, still handles the others and does not throw", async () => {
    const { calls, log, backlogFor } = fakes("TASK-P.1");
    await expect(runSubtaskCascade({ project, cascade, backlogFor, log })).resolves.toBeUndefined();
    expect(calls).toHaveLength(2);
    expect(log.warn).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ project: "a", parentId: "TASK-P", taskId: "TASK-P.1", error: "write failed" }));
  });
});
