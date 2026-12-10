/** Browser tab titles for each route. */
import type { Route } from "./route.js";
import type { DataState } from "./state.js";

export const APP_TITLE = "factory";
const TITLE_SEPARATOR = " · ";
const BOARD_LABEL = "Board";
const RUNS_LABEL = "Runs";
const NOT_FOUND_LABEL = "Not found";

/** The tab title for a route; the task title comes from the project's loaded task list when present. */
export function pageTitle(route: Route, state: DataState): string {
  const parts: string[] = [];
  switch (route.page) {
    case "board":
      parts.push(route.project === undefined ? BOARD_LABEL : `${route.project} ${BOARD_LABEL.toLowerCase()}`);
      break;
    case "runs":
      parts.push(route.project === undefined ? RUNS_LABEL : `${route.project} ${RUNS_LABEL.toLowerCase()}`);
      break;
    case "task": {
      const found = state.tasks[route.project]?.find((t) => t.taskId === route.taskId);
      parts.push(found?.title ? `${route.taskId} ${found.title}` : route.taskId, route.project);
      break;
    }
    case "not-found":
      parts.push(NOT_FOUND_LABEL);
      break;
  }
  parts.push(APP_TITLE);
  return parts.join(TITLE_SEPARATOR);
}
