import type { ProjectInfo, RunSummary, TaskItem } from "./types.js";

export const API_PREFIX = "/api";
export const EVENTS_PATH = `${API_PREFIX}/events`;

export class ApiError extends Error {}

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

/** Appends `?project=<slug>` when a project is selected. */
export function withProject(path: string, project: string | undefined): string {
  return project === undefined ? path : `${path}?project=${encodeURIComponent(project)}`;
}

/** GETs a JSON path with the cookie credentials; throws ApiError with a readable message on any failure. */
export async function getJson<T>(path: string, fetcher: Fetcher = fetch): Promise<T> {
  let response: Response;
  try {
    response = await fetcher(path, { credentials: "same-origin", headers: { Accept: "application/json" } });
  } catch (error) {
    throw new ApiError(`Cannot reach factoryd for ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!response.ok) {
    let detail = "";
    try {
      const body = (await response.json()) as { error?: { code?: unknown; message?: unknown } };
      const { code, message } = body.error ?? {};
      if (typeof message === "string") detail = `: ${message}${typeof code === "string" ? ` (${code})` : ""}`;
    } catch {
      // The body was not JSON; the status line is enough.
    }
    throw new ApiError(`${path} failed with ${response.status}${detail}`);
  }
  return (await response.json()) as T;
}

export async function fetchProjects(fetcher?: Fetcher): Promise<ProjectInfo[]> {
  return (await getJson<{ projects: ProjectInfo[] }>(`${API_PREFIX}/projects`, fetcher)).projects;
}

export async function fetchProjectTasks(slug: string, fetcher?: Fetcher): Promise<TaskItem[]> {
  const path = `${API_PREFIX}/projects/${encodeURIComponent(slug)}/tasks`;
  return (await getJson<{ tasks: TaskItem[] }>(path, fetcher)).tasks;
}

export async function fetchRuns(project: string | undefined, fetcher?: Fetcher): Promise<RunSummary[]> {
  return (await getJson<{ runs: RunSummary[] }>(withProject(`${API_PREFIX}/runs`, project), fetcher)).runs;
}
