import { describe, expect, it } from "vitest";
import { run, task } from "./fixtures.js";
import { DONE_COLUMN_LIMIT, OTHER_COLUMN_TITLE, columnStatuses, groupIntoColumns, priorityBadge, parseSort, sortQuery, sortTasks } from "./kanban.js";
import { parseRoute, routePath, withRouteProject } from "./route.js";
import type { TaskItem } from "./types.js";

const raw = (priority: string | null, ordinal: number | null) => ({ priority, ordinal });
const ids = (tasks: TaskItem[]): string[] => tasks.map((t) => t.taskId);

describe("groupIntoColumns", () => {
  it("makes one column per status in each project's own order, even when status names differ", () => {
    const alpha = { statuses: ["To Do", "Up Next", "Done"], doneStatus: "Done" };
    const beta = { statuses: ["Backlog", "Next Up", "Shipped"], doneStatus: "Shipped" };
    const alphaCols = groupIntoColumns(alpha, [task({ taskId: "A-1", status: "Up Next" })], "backlog");
    const betaCols = groupIntoColumns(beta, [task({ taskId: "B-1", status: "Next Up" })], "backlog");
    expect(alphaCols.map((c) => c.title)).toEqual(["To Do", "Up Next", "Done"]);
    expect(betaCols.map((c) => c.title)).toEqual(["Backlog", "Next Up", "Shipped"]);
    expect(ids(alphaCols[1]!.tasks)).toEqual(["A-1"]);
    expect(ids(betaCols[1]!.tasks)).toEqual(["B-1"]);
    expect(alphaCols.some((c) => c.other)).toBe(false);
  });

  it("puts tasks with a status outside the list in one extra column at the end", () => {
    const columns = groupIntoColumns(
      { statuses: ["To Do", "Done"], doneStatus: "Done" },
      [task({ taskId: "T-1", status: "To Do" }), task({ taskId: "T-2", status: "Weird" }), task({ taskId: "T-3", status: "Odd" })],
      "backlog",
    );
    expect(columns.map((c) => c.title)).toEqual(["To Do", "Done", OTHER_COLUMN_TITLE]);
    expect(columns[2]!.other).toBe(true);
    expect(ids(columns[2]!.tasks)).toEqual(["T-2", "T-3"]);
  });

  it("uses only the extra column when the project lists no statuses", () => {
    const columns = groupIntoColumns({ statuses: [], doneStatus: null }, [task()], "backlog");
    expect(columns.map((c) => c.title)).toEqual([OTHER_COLUMN_TITLE]);
  });
});

describe("sortTasks", () => {
  it("backlog: ordinal ascending, nulls last, ties by task number", () => {
    const tasks = [
      task({ taskId: "T-10", raw: raw(null, null) }),
      task({ taskId: "T-3", raw: raw(null, 2) }),
      task({ taskId: "T-2", raw: raw(null, null) }),
      task({ taskId: "T-9", raw: raw(null, 1) }),
      task({ taskId: "T-4", raw: raw(null, 2) }),
    ];
    expect(ids(sortTasks(tasks, "backlog"))).toEqual(["T-9", "T-3", "T-4", "T-2", "T-10"]);
  });

  it("priority: high, medium, low, none, ties by task number", () => {
    const tasks = [
      task({ taskId: "T-1" }),
      task({ taskId: "T-2", raw: raw("low", null) }),
      task({ taskId: "T-3", raw: raw("high", null) }),
      task({ taskId: "T-4", raw: raw("medium", null) }),
      task({ taskId: "T-5", raw: raw("high", null) }),
    ];
    expect(ids(sortTasks(tasks, "priority"))).toEqual(["T-3", "T-5", "T-4", "T-2", "T-1"]);
  });

  it("updated: newest first, ties by task number", () => {
    const tasks = [task({ taskId: "T-1", updatedAt: 10 }), task({ taskId: "T-2", updatedAt: 30 }), task({ taskId: "T-3", updatedAt: 30 }), task({ taskId: "T-4", updatedAt: 20 })];
    expect(ids(sortTasks(tasks, "updated"))).toEqual(["T-2", "T-3", "T-4", "T-1"]);
  });

  it("puts runs waiting on the human first under every sort, then sorts the rest by the mode", () => {
    const tasks = [
      task({ taskId: "T-1", updatedAt: 50, raw: { priority: "high", ordinal: 1 } }),
      task({ taskId: "T-2", updatedAt: 40, raw: { priority: "medium", ordinal: 2 }, openRun: run({ state: "implement" }) }),
      task({ taskId: "T-3", updatedAt: 10, raw: { priority: null, ordinal: 9 }, openRun: run({ state: "blocked" }) }),
      task({ taskId: "T-4", updatedAt: 30, raw: { priority: "low", ordinal: 3 } }),
      task({ taskId: "T-5", updatedAt: 5, raw: { priority: "low", ordinal: null }, openRun: run({ state: "awaiting-human" }) }),
    ];
    expect(ids(sortTasks(tasks, "backlog"))).toEqual(["T-3", "T-5", "T-1", "T-2", "T-4"]);
    expect(ids(sortTasks(tasks, "priority"))).toEqual(["T-5", "T-3", "T-1", "T-2", "T-4"]);
    expect(ids(sortTasks(tasks, "updated"))).toEqual(["T-3", "T-5", "T-1", "T-2", "T-4"]);
  });

  it("does not change the input array", () => {
    const tasks = [task({ taskId: "T-2" }), task({ taskId: "T-1" })];
    sortTasks(tasks, "backlog");
    expect(ids(tasks)).toEqual(["T-2", "T-1"]);
  });
});

describe("done column limit", () => {
  const project = { statuses: ["To Do", "Done"], doneStatus: "Done" };
  // T-1 is the oldest, T-12 the newest; ordinals put the oldest first in backlog order.
  const done = Array.from({ length: 12 }, (_, i) => task({ taskId: `T-${i + 1}`, status: "Done", updatedAt: 1000 + i, raw: raw(null, i + 1) }));
  const todo = Array.from({ length: 12 }, (_, i) => task({ taskId: `U-${i + 1}`, status: "To Do" }));

  it("shows the 10 most recently updated, ordered by the sort, and reports the full count", () => {
    const [todoCol, doneCol] = groupIntoColumns(project, [...todo, ...done], "backlog");
    expect(DONE_COLUMN_LIMIT).toBe(10);
    expect(doneCol!.tasks).toHaveLength(12);
    expect(ids(doneCol!.visible)).toEqual(["T-3", "T-4", "T-5", "T-6", "T-7", "T-8", "T-9", "T-10", "T-11", "T-12"]);
    expect(todoCol!.visible).toHaveLength(12);
  });

  it("shows every task when expanded", () => {
    const doneCol = groupIntoColumns(project, done, "backlog", true)[1]!;
    expect(doneCol.visible).toHaveLength(12);
  });

  it("does not limit a column whose name is not the done status", () => {
    expect(groupIntoColumns({ statuses: ["To Do", "Done"], doneStatus: null }, done, "backlog")[1]!.visible).toHaveLength(12);
  });

  it("keeps a task with an open run in the collapsed done column even when it is the oldest", () => {
    const waiting = task({ taskId: "T-0", status: "Done", updatedAt: 1, openRun: run({ state: "awaiting-human" }) });
    const doneCol = groupIntoColumns(project, [...done, waiting], "backlog")[1]!;
    expect(doneCol.visible).toHaveLength(10);
    expect(ids(doneCol.visible)).toContain("T-0");
    expect(ids(doneCol.visible)).not.toContain("T-3");
  });
});

describe("priorityBadge", () => {
  it("shows high and medium only", () => {
    expect(priorityBadge(task({ raw: { priority: "high" } }))).toBe("high");
    expect(priorityBadge(task({ raw: { priority: "Medium" } }))).toBe("medium");
    expect(priorityBadge(task({ raw: { priority: "low" } }))).toBeNull();
    expect(priorityBadge(task({ raw: { priority: null } }))).toBeNull();
  });
});

describe("columnStatuses", () => {
  it("uses the project's list when known, else the tasks' statuses in task-number order", () => {
    expect(columnStatuses({ statuses: ["A", "B"] }, [task({ status: "Z" })])).toEqual({ statuses: ["A", "B"], known: true });
    const tasks = [task({ taskId: "T-3", status: "Done" }), task({ taskId: "T-1", status: "To Do" }), task({ taskId: "T-2", status: "Done" })];
    expect(columnStatuses({ statuses: [] }, tasks)).toEqual({ statuses: ["To Do", "Done"], known: false });
  });
});

describe("task updated time", () => {
  it("sorts by Backlog's own updatedAt date before the snapshot time", () => {
    const older = task({ taskId: "T-1", updatedAt: 9_000, raw: { updatedAt: "2026-11-01T00:00:00Z" } });
    const newer = task({ taskId: "T-2", updatedAt: 1_000, raw: { updatedAt: "2026-11-20T00:00:00Z" } });
    const noDate = task({ taskId: "T-3", updatedAt: 5_000, raw: {} });
    expect(ids(sortTasks([older, noDate, newer], "updated"))).toEqual(["T-2", "T-1", "T-3"]);
  });
});

describe("sort in the URL", () => {
  it("parses known modes and falls back to backlog", () => {
    expect(parseSort("?sort=priority")).toBe("priority");
    expect(parseSort("?sort=needs-you")).toBe("backlog");
    expect(parseSort("?sort=bogus")).toBe("backlog");
    expect(parseSort("")).toBe("backlog");
    expect(sortQuery("backlog")).toBe("");
    expect(sortQuery("updated")).toBe("sort=updated");
  });

  it("round-trips board routes with and without a project", () => {
    for (const route of [{ page: "board", sort: "updated" }, { page: "board", project: "alpha", sort: "priority" }, { page: "board", project: "alpha" }, { page: "board" }] as const) {
      const [pathname, search] = routePath(route).split("?");
      expect(parseRoute(pathname ?? "", search ? `?${search}` : "")).toEqual(route);
    }
    expect(routePath({ page: "board", project: "a", sort: "priority" })).toBe("/p/a?sort=priority");
  });

  it("keeps the sort when the project filter changes", () => {
    expect(withRouteProject({ page: "board", sort: "priority" }, "beta")).toEqual({ page: "board", project: "beta", sort: "priority" });
    expect(withRouteProject({ page: "board", project: "beta", sort: "priority" }, undefined)).toEqual({ page: "board", sort: "priority" });
    expect(withRouteProject({ page: "board" }, "beta")).toEqual({ page: "board", project: "beta" });
  });
});
