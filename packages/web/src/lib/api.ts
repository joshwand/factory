import type { BuildStatus, ProjectInfo, RunResponse, RunSummary, TaskItem, TaskResponse } from "./types.js";

export const API_PREFIX = "/api";
export const EVENTS_PATH = `${API_PREFIX}/events`;

/** A failed API call. `status` is the HTTP status (0 when the daemon was unreachable); `code` is the `{error:{code}}` body code when there was one. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string | undefined;

  constructor(message: string, status = 0, code?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export type Fetcher = (input: string, init?: RequestInit) => Promise<Response>;

/** Appends `?project=<slug>` when a project is selected. */
export function withProject(path: string, project: string | undefined): string {
  return project === undefined ? path : `${path}?project=${encodeURIComponent(project)}`;
}

/** GETs a path with the cookie credentials and returns the successful response; throws ApiError on any failure. */
async function getOk(path: string, accept: string, fetcher: Fetcher): Promise<Response> {
  let response: Response;
  try {
    response = await fetcher(path, { credentials: "same-origin", headers: { Accept: accept } });
  } catch (error) {
    throw new ApiError(`Cannot reach factoryd for ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (response.ok) return response;
  let detail = "";
  let errorCode: string | undefined;
  try {
    const body = (await response.json()) as { error?: { code?: unknown; message?: unknown } };
    const { code, message } = body.error ?? {};
    if (typeof code === "string") errorCode = code;
    if (typeof message === "string") detail = `: ${message}${errorCode ? ` (${errorCode})` : ""}`;
  } catch {
    // The body was not JSON; the status line is enough.
  }
  throw new ApiError(`${path} failed with ${response.status}${detail}`, response.status, errorCode);
}

/**
 * Answers the open questions of a waiting run. Resolves with the updated run response; on an
 * error response throws an ApiError whose `code` is the server's error code and whose message
 * is the server's message (or the status line when the body has none).
 */
export async function postReply(runId: number, text: string, fetcher: Fetcher = fetch): Promise<RunResponse> {
  const path = `${API_PREFIX}/runs/${runId}/reply`;
  let response: Response;
  try {
    response = await fetcher(path, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ text }),
    });
  } catch (error) {
    throw new ApiError(`Cannot reach factoryd for ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (response.ok) return (await response.json()) as RunResponse;
  let code: string | undefined;
  let message = `${path} failed with ${response.status}`;
  try {
    const errorBody = (await response.json()) as { error?: { code?: unknown; message?: unknown } };
    if (typeof errorBody.error?.code === "string") code = errorBody.error.code;
    if (typeof errorBody.error?.message === "string") message = errorBody.error.message;
  } catch {
    // The body was not JSON; the status line is enough.
  }
  throw new ApiError(message, response.status, code);
}

/** The actions on a run, each a POST to `/api/runs/:id/<action>`: abort, retry and resume for a blocked run, approve for an awaiting-human one, approve-plan (and abort) for an awaiting-plan one. */
export type RunAction = "abort" | "retry" | "resume" | "approve" | "approve-plan" | "send-back" | "resolve-conflicts";

/** The body of a send back: the human's comment (the server's field is `text`). */
export interface SendBackBody {
  text: string;
}

/** The body of a resolve-conflicts request: the operator's optional guidance (the server's field is `text`). */
export interface ResolveConflictsBody {
  text?: string;
}

/** The limits a resume can give: turns and minutes for the resumed step only, USD added to the run budget. */
export interface ResumeBody {
  turns?: number;
  minutes?: number;
  budgetUsd?: number;
}

/**
 * Aborts, retries or resumes a blocked run, or approves an awaiting-human one. `body` carries the limits of a resume. Resolves with
 * the old run's response (and, for a retry, the new run's id); on an error response throws an ApiError whose `code` is the server's
 * error code.
 */
export async function postRunAction(
  runId: number,
  action: RunAction,
  fetcher: Fetcher = fetch,
  body?: ResumeBody | SendBackBody | ResolveConflictsBody,
): Promise<RunResponse & { newRunId?: number }> {
  const response = await postJson(`${API_PREFIX}/runs/${runId}/${action}`, fetcher, body);
  return (await response.json()) as RunResponse & { newRunId?: number };
}

/** POSTs (a JSON body when given) with the cookie credentials and returns the successful response; throws ApiError on any failure, with the server's error code. */
async function postJson(path: string, fetcher: Fetcher, body?: unknown): Promise<Response> {
  let response: Response;
  try {
    response = await fetcher(path, {
      method: "POST",
      credentials: "same-origin",
      headers: { Accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    throw new ApiError(`Cannot reach factoryd for ${path}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (response.ok) return response;
  let code: string | undefined;
  let message = `${path} failed with ${response.status}`;
  try {
    const errorBody = (await response.json()) as { error?: { code?: unknown; message?: unknown } };
    if (typeof errorBody.error?.code === "string") code = errorBody.error.code;
    if (typeof errorBody.error?.message === "string") message = errorBody.error.message;
  } catch {
    // The body was not JSON; the status line is enough.
  }
  throw new ApiError(message, response.status, code);
}

/** GETs a JSON path with the cookie credentials; throws ApiError with a readable message on any failure. */
export async function getJson<T>(path: string, fetcher: Fetcher = fetch): Promise<T> {
  return (await (await getOk(path, "application/json", fetcher)).json()) as T;
}

/** GETs a text path with the cookie credentials; same error handling as getJson. */
export async function getText(path: string, fetcher: Fetcher = fetch): Promise<string> {
  return (await getOk(path, "text/plain, */*", fetcher)).text();
}

/** URL of a file under a run's evidence folder; every path segment is URI-encoded. */
export function evidenceFileUrl(runId: number, path: string): string {
  const encoded = path.split("/").map(encodeURIComponent).join("/");
  return `${API_PREFIX}/runs/${runId}/evidence/${encoded}`;
}

/** The build watcher state from GET /api/factoryd. */
export async function fetchFactorydStatus(fetcher?: Fetcher): Promise<BuildStatus> {
  return (await getJson<{ build: BuildStatus }>(`${API_PREFIX}/factoryd`, fetcher)).build;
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

export async function fetchTask(slug: string, taskId: string, fetcher?: Fetcher): Promise<TaskResponse> {
  return getJson<TaskResponse>(`${API_PREFIX}/projects/${encodeURIComponent(slug)}/tasks/${encodeURIComponent(taskId)}`, fetcher);
}

export async function fetchRun(runId: number, fetcher?: Fetcher): Promise<RunResponse> {
  return getJson<RunResponse>(`${API_PREFIX}/runs/${runId}`, fetcher);
}

/** The server's answer to assigning a task to factory. `held` is true when the writes wait for main to return to `branch`. */
export interface AssignToFactoryResponse {
  taskId: string;
  assignees: string[];
  status: string;
  held: boolean;
  branch?: string;
}

/**
 * Asks factoryd to assign a task to factory the way the project's factory.yml says (the server picks the assignee and
 * ready status). On an error response throws an ApiError whose `code` is the server's error code.
 */
export async function postAssignToFactory(project: string, taskId: string, fetcher: Fetcher = fetch): Promise<AssignToFactoryResponse> {
  const path = `${API_PREFIX}/projects/${encodeURIComponent(project)}/tasks/${encodeURIComponent(taskId)}/assign-factory`;
  const response = await postJson(path, fetcher);
  return (await response.json()) as AssignToFactoryResponse;
}
