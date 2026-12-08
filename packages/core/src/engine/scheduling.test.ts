import { describe, expect, it } from "vitest";
import type { Run, TaskSnapshot } from "../store/index.js";
import { RUN_STATE } from "./constants.js";
import { orderRuns, queuePositions, selectRunsToStart } from "./scheduling.js";

function run(id: number, state: string, projectId = 1): Run {
  return {
    id,
    projectId,
    taskId: `TASK-${id}`,
    runNumber: 1,
    state,
    branch: null,
    worktreePath: null,
    baseSha: null,
    factoryVersion: "v",
    createdAt: id,
    updatedAt: id,
    outcome: null,
    round: 1,
    targetBranch: null,
    featureBranch: null,
    budgetExtraUsd: 0,
  };
}

function snapshots(raw: Record<number, { priority?: string; ordinal?: number }>) {
  return (r: Run): TaskSnapshot | undefined =>
    raw[r.id] ? { projectId: r.projectId, taskId: r.taskId, status: "To Do", assignees: [], title: "t", updatedAt: 0, raw: raw[r.id] } : undefined;
}

const ids = (runs: Run[]) => runs.map((r) => r.id);

describe("orderRuns", () => {
  it("puts a merging run first, then mid-flight runs, then queued runs", () => {
    const open = [run(1, RUN_STATE.queued), run(2, RUN_STATE.implement), run(3, RUN_STATE.merging), run(4, RUN_STATE.review)];
    expect(ids(orderRuns(open, () => undefined))).toEqual([3, 2, 4, 1]);
  });

  it("orders queued runs by priority, then ordinal, then run id", () => {
    const open = [1, 2, 3, 4, 5, 6].map((id) => run(id, RUN_STATE.queued));
    const raw = {
      1: { priority: "low", ordinal: 1 },
      2: { priority: "high", ordinal: 9 },
      3: { priority: "high", ordinal: 2 },
      4: {},
      5: { priority: "Medium" },
      6: { priority: "high" },
    };
    expect(ids(orderRuns(open, snapshots(raw)))).toEqual([3, 2, 6, 5, 1, 4]);
  });

  it("leaves out runs that are not schedulable", () => {
    const open = [run(1, RUN_STATE.awaitingHuman), run(2, RUN_STATE.blocked), run(3, RUN_STATE.queued)];
    expect(ids(orderRuns(open, () => undefined))).toEqual([3]);
  });
});

describe("selectRunsToStart", () => {
  const limits = (global: number, perProject: number) => ({ global, forProject: () => perProject });
  const start = (open: Run[], active: number[], l = limits(3, 1), resumeAll = false) => {
    const counts = new Map<number, number>();
    for (const id of active) {
      const projectId = open.find((r) => r.id === id)!.projectId;
      counts.set(projectId, (counts.get(projectId) ?? 0) + 1);
    }
    return ids(
      selectRunsToStart(
        orderRuns(open, () => undefined).filter((r) => !active.includes(r.id)),
        counts,
        l,
        resumeAll,
      ),
    );
  };

  it("starts one queued run per project and ignores awaiting-human runs", () => {
    const open = [run(1, RUN_STATE.queued, 1), run(2, RUN_STATE.queued, 1), run(3, RUN_STATE.queued, 2), run(4, RUN_STATE.awaitingHuman, 2)];
    expect(start(open, [])).toEqual([1, 3]);
  });

  it("does not start a queued run in a project that has a run in flight", () => {
    const open = [run(1, RUN_STATE.implement, 1), run(2, RUN_STATE.queued, 1), run(3, RUN_STATE.queued, 2)];
    expect(start(open, [1])).toEqual([3]);
  });

  it("stops at the global limit", () => {
    const open = [run(1, RUN_STATE.queued, 1), run(2, RUN_STATE.queued, 2), run(3, RUN_STATE.queued, 3)];
    expect(start(open, [], limits(2, 1))).toEqual([1, 2]);
  });

  it("holds a mid-flight run that a reply just resumed while its project is full, and starts it before queued runs when a slot frees", () => {
    const open = [run(1, RUN_STATE.implement, 1), run(2, RUN_STATE.implement, 1), run(3, RUN_STATE.queued, 1)];
    expect(start(open, [1])).toEqual([]);
    expect(start(open.filter((r) => r.id !== 1), [])).toEqual([2]);
  });

  it("does not let resumed runs push the global count past the limit", () => {
    const open = [run(1, RUN_STATE.implement, 1), run(2, RUN_STATE.implement, 2), run(3, RUN_STATE.implement, 3), run(4, RUN_STATE.review, 4)];
    expect(start(open, [1, 2, 3])).toEqual([]);
  });

  it("starts every mid-flight run on the first pass after a start, over the limits", () => {
    const open = [run(1, RUN_STATE.verify, 1), run(2, RUN_STATE.verify, 1), run(3, RUN_STATE.queued, 2)];
    expect(start(open, [], limits(1, 1), true)).toEqual([1, 2]);
  });
});

describe("queuePositions", () => {
  it("numbers queued runs in scheduler order from 1", () => {
    const open = [run(1, RUN_STATE.queued), run(2, RUN_STATE.queued), run(3, RUN_STATE.implement)];
    const raw = { 2: { priority: "high" } };
    expect([...queuePositions(open, snapshots(raw))]).toEqual([
      [2, 1],
      [1, 2],
    ]);
  });
});
