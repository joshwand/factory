import { sortTasksById } from "./state.js";
import { needsHuman } from "./runs.js";
import type { ProjectInfo, TaskItem } from "./types.js";

export const SORT_MODES = ["backlog", "priority", "updated"] as const;
export type SortMode = (typeof SORT_MODES)[number];
export const DEFAULT_SORT: SortMode = "backlog";
export const SORT_PARAM = "sort";

export const SORT_LABELS: Record<SortMode, string> = {
  backlog: "Backlog order",
  priority: "Priority",
  updated: "Recently updated",
};

/** How many tasks the done column shows until the user expands it. */
export const DONE_COLUMN_LIMIT = 10;

/** Title of the column that collects tasks whose status is not in the project's list. */
export const OTHER_COLUMN_TITLE = "Other status";

/** Reads the sort mode from a query string; anything unknown or absent gives the default. */
export function parseSort(search: string): SortMode {
  const value = new URLSearchParams(search).get(SORT_PARAM);
  return SORT_MODES.find((mode) => mode === value) ?? DEFAULT_SORT;
}

/** The query-string pair for a sort mode, or "" for the default (so default URLs stay clean). */
export function sortQuery(sort: SortMode): string {
  return sort === DEFAULT_SORT ? "" : `${SORT_PARAM}=${sort}`;
}

const PRIORITY_RANK: Record<string, number> = { high: 0, medium: 1, low: 2 };
const NO_PRIORITY_RANK = 3;

function rawField(task: TaskItem, key: string): unknown {
  const raw = task.raw;
  return typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>)[key] : undefined;
}

/** The task's Backlog ordinal, or null when it has none. */
export function ordinalOf(task: TaskItem): number | null {
  const value = rawField(task, "ordinal");
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * When the task itself last changed: Backlog's own updatedAt (or createdAt) date, falling back
 * to the time factory stored its snapshot.
 */
export function taskUpdatedTime(task: TaskItem): number {
  for (const key of ["updatedAt", "createdAt"]) {
    const value = rawField(task, key);
    const time = typeof value === "string" ? Date.parse(value) : Number.NaN;
    if (Number.isFinite(time)) return time;
  }
  return task.updatedAt;
}

/** 0 for high, 1 medium, 2 low, 3 for no priority. */
export function priorityRank(task: TaskItem): number {
  const value = rawField(task, "priority");
  return typeof value === "string" ? (PRIORITY_RANK[value.toLowerCase()] ?? NO_PRIORITY_RANK) : NO_PRIORITY_RANK;
}

/** 0 when the task's open run waits on the human, else 1; every sort puts these tasks first. */
export function waitingRank(task: TaskItem): number {
  return task.openRun !== null && needsHuman(task.openRun.state) ? 0 : 1;
}

/** Priorities shown as a badge on the card; low and none are left off to keep cards quiet. */
export const BADGE_PRIORITIES = ["high", "medium"] as const;

/** The priority badge for a card, or null when the task's priority is low or unset. */
export function priorityBadge(task: TaskItem): (typeof BADGE_PRIORITIES)[number] | null {
  const value = rawField(task, "priority");
  const lower = typeof value === "string" ? value.toLowerCase() : "";
  return BADGE_PRIORITIES.find((p) => p === lower) ?? null;
}

/** Sorts a copy of the tasks: runs waiting on the human first, then by the mode; task number breaks every tie. */
export function sortTasks(tasks: TaskItem[], mode: SortMode): TaskItem[] {
  const byNumber = sortTasksById(tasks);
  const rank = new Map(byNumber.map((t, i) => [t, i]));
  const tie = (a: TaskItem, b: TaskItem): number => (rank.get(a) ?? 0) - (rank.get(b) ?? 0);
  const compare = (a: TaskItem, b: TaskItem): number => {
    switch (mode) {
      case "backlog": {
        const x = ordinalOf(a);
        const y = ordinalOf(b);
        if (x === y) return 0;
        if (x === null) return 1;
        if (y === null) return -1;
        return x - y;
      }
      case "priority":
        return priorityRank(a) - priorityRank(b);
      case "updated":
        return taskUpdatedTime(b) - taskUpdatedTime(a);
    }
  };
  return [...byNumber].sort((a, b) => waitingRank(a) - waitingRank(b) || compare(a, b) || tie(a, b));
}

/**
 * The tasks a collapsed done column shows: every task with an open run (so a run waiting on the
 * human is never hidden), then the most recently updated others until `limit` is reached.
 */
export function mostRecentlyUpdated(tasks: TaskItem[], limit: number): TaskItem[] {
  const withRun = tasks.filter((t) => t.openRun !== null);
  const rest = sortTasks(tasks.filter((t) => t.openRun === null), "updated");
  return [...withRun, ...rest.slice(0, Math.max(0, limit - withRun.length))];
}

/**
 * The statuses to lay out as columns: the project's own list when factoryd has it, otherwise the
 * distinct statuses of its tasks in task-number order (`known` false), so a project whose config
 * was not loaded still shows real columns rather than one "Other status" pile.
 */
export function columnStatuses(project: Pick<ProjectInfo, "statuses">, tasks: TaskItem[]): { statuses: string[]; known: boolean } {
  if (project.statuses && project.statuses.length > 0) return { statuses: project.statuses, known: true };
  return { statuses: [...new Set(sortTasksById(tasks).map((t) => t.status))], known: false };
}

export interface Column {
  /** The Backlog status, or OTHER_COLUMN_TITLE for the extra column. */
  title: string;
  /** True for the extra column of tasks whose status the project does not list. */
  other: boolean;
  /** Every task in the column, sorted by the mode. */
  tasks: TaskItem[];
  /** Tasks shown before expanding; equals tasks.length unless this is the done column over the limit. */
  visible: TaskItem[];
}

/**
 * Groups tasks into one column per status in config order, plus a final extra column when some
 * task has a status outside the list. The done column keeps its DONE_COLUMN_LIMIT most recently
 * updated tasks in `visible`, ordered by the mode, unless `expandDone` is set.
 */
export function groupIntoColumns(
  project: Pick<ProjectInfo, "statuses" | "doneStatus">,
  tasks: TaskItem[],
  mode: SortMode,
  expandDone = false,
): Column[] {
  const statuses = project.statuses ?? [];
  const known = new Set(statuses);
  const columns: Column[] = statuses.map((status) => {
    const inStatus = tasks.filter((t) => t.status === status);
    const sorted = sortTasks(inStatus, mode);
    const limited = !expandDone && status === project.doneStatus && inStatus.length > DONE_COLUMN_LIMIT;
    const visible = limited ? sortTasks(mostRecentlyUpdated(inStatus, DONE_COLUMN_LIMIT), mode) : sorted;
    return { title: status, other: false, tasks: sorted, visible };
  });
  const strays = sortTasks(
    tasks.filter((t) => !known.has(t.status)),
    mode,
  );
  if (strays.length > 0) columns.push({ title: OTHER_COLUMN_TITLE, other: true, tasks: strays, visible: strays });
  return columns;
}
