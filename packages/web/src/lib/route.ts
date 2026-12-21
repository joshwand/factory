/** Routes of the web app, parsed from and formatted to URL paths. */
import { DEFAULT_SORT, type SortMode, parseSort, sortQuery } from "./kanban.js";

export type Route =
  | { page: "board"; project?: string; sort?: SortMode }
  | { page: "runs"; project?: string }
  | { page: "task"; project: string; taskId: string; run?: number; artifact?: string; statement?: string }
  | { page: "not-found"; path: string };

const PROJECT_PARAM = "project";
const BOARD_PATH = "/";
const RUNS_PATH = "/runs";
const PROJECT_PREFIX = "/p/";
const TASK_SEGMENT = "t";
const RUN_PARAM = "run";
const ARTIFACT_PARAM = "artifact";
const RUN_ID_PATTERN = /^[1-9]\d*$/;

/** Parses a pathname and query string into a route. */
export function parseRoute(pathname: string, search: string): Route {
  const trimmed = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  const project = new URLSearchParams(search).get(PROJECT_PARAM) ?? undefined;
  const sort = parseSort(search);
  const withSort = (route: { page: "board"; project?: string }): Route => (sort === DEFAULT_SORT ? route : { ...route, sort });
  if (trimmed === BOARD_PATH) return withSort(project === undefined ? { page: "board" } : { page: "board", project });
  if (trimmed === RUNS_PATH) return project === undefined ? { page: "runs" } : { page: "runs", project };
  if (trimmed.startsWith(PROJECT_PREFIX)) {
    let parts: string[];
    try {
      parts = trimmed.slice(PROJECT_PREFIX.length).split("/").map(decodeURIComponent);
    } catch {
      return { page: "not-found", path: pathname };
    }
    const [slug, segment, taskId] = parts;
    if (slug && parts.length === 1) return withSort({ page: "board", project: slug });
    if (slug && segment === TASK_SEGMENT && taskId && parts.length === 3) {
      const params = new URLSearchParams(search);
      const runParam = params.get(RUN_PARAM);
      const runId = runParam !== null && RUN_ID_PATTERN.test(runParam) ? Number(runParam) : undefined;
      const statement = params.get("statement");
      const artifact = params.get(ARTIFACT_PARAM) || undefined;
      return {
        page: "task",
        project: slug,
        taskId,
        ...(runId === undefined ? {} : { run: runId }),
        ...(runId && statement && /^(all|s[1-9]\d*)$/.test(statement) ? { statement } : {}),
        ...(artifact === undefined ? {} : { artifact }),
      };
    }
  }
  return { page: "not-found", path: pathname };
}

/** Formats a route as a URL path (with query string for the runs view). */
export function routePath(route: Route): string {
  switch (route.page) {
    case "board": {
      const base = route.project === undefined ? BOARD_PATH : `${PROJECT_PREFIX}${encodeURIComponent(route.project)}`;
      const query = sortQuery(route.sort ?? DEFAULT_SORT);
      return query === "" ? base : `${base}?${query}`;
    }
    case "runs":
      return route.project === undefined ? RUNS_PATH : `${RUNS_PATH}?${PROJECT_PARAM}=${encodeURIComponent(route.project)}`;
    case "task": {
      const base = `${PROJECT_PREFIX}${encodeURIComponent(route.project)}/${TASK_SEGMENT}/${encodeURIComponent(route.taskId)}`;
      const params = new URLSearchParams();
      if (route.run !== undefined) params.set(RUN_PARAM, String(route.run));
      if (route.statement && route.run) params.set("statement", route.statement);
      if (route.artifact !== undefined) params.set(ARTIFACT_PARAM, route.artifact);
      const query = params.toString();
      return query === "" ? base : `${base}?${query}`;
    }
    case "not-found":
      return route.path;
  }
}

/** The project a route is filtered to, if any. */
export function routeProject(route: Route): string | undefined {
  return route.page === "not-found" ? undefined : route.project;
}

/** The same page with a different project filter (a task page falls back to the board); the board keeps its sort. */
export function withRouteProject(route: Route, project: string | undefined): Route {
  if (route.page === "runs") return project === undefined ? { page: "runs" } : { page: "runs", project };
  const sort = route.page === "board" && route.sort !== undefined ? { sort: route.sort } : {};
  return project === undefined ? { page: "board", ...sort } : { page: "board", project, ...sort };
}
