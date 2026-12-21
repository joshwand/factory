import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { EVENTS_PATH, fetchFactorydStatus, fetchProjectTasks, fetchProjects, fetchRuns, withProject } from "./api.js";
import { AWAITING_HUMAN_STATE } from "./runs.js";
import { RequestSequence, openStream } from "./stream.js";
import { type DataState, applyRunMessage, applyStepMessage, emptyState, stepChangesCost } from "./state.js";
import type { BuildStatus, EventMessage, FactorydMessage, ProjectInfo, RunMessage, RunSummary, StepMessage, TaskItem } from "./types.js";

type Action =
  | { type: "projects"; projects: ProjectInfo[] }
  | { type: "tasks"; slug: string; tasks: TaskItem[] }
  | { type: "runs"; runs: RunSummary[] }
  | { type: "build"; build: BuildStatus | null }
  | { type: "replace"; update: (state: DataState) => DataState };

function reduce(state: DataState, action: Action): DataState {
  switch (action.type) {
    case "projects":
      return { ...state, projects: action.projects };
    case "tasks":
      return { ...state, tasks: { ...state.tasks, [action.slug]: action.tasks } };
    case "runs":
      return { ...state, runs: action.runs };
    case "build":
      return { ...state, build: action.build };
    case "replace":
      return action.update(state);
  }
}

export interface FactoryData {
  state: DataState;
  /** The last API or stream failure, or undefined when the last load succeeded. */
  error: string | undefined;
  /** Refetches one project's tasks, for a change the stream may not report soon enough (a reply that resumed a run). */
  refreshTasks: (slug: string) => void;
}

/** Banner text for a stream the browser closed for good, which usually means the session cookie is missing or was revoked. */
export const SIGN_IN_AGAIN_MESSAGE = (retryInMs: number): string =>
  `Live updates stopped (the session may have expired after a factoryd restart). Run \`factory open\` to sign in again; retrying in ${Math.round(retryInMs / 1000)}s`;

const parse = <T,>(event: MessageEvent): T => JSON.parse(String(event.data)) as T;

/**
 * Loads projects, tasks and runs (for one project or all) and keeps them current from the
 * /api/events stream. After a stream error the next `open` refetches everything, since the
 * server does not replay changes missed while disconnected.
 */
export function useFactoryData(project: string | undefined): FactoryData {
  const [state, dispatch] = useReducer(reduce, emptyState);
  const [error, setError] = useState<string>();
  const stateRef = useRef(state);
  stateRef.current = state;

  const sequences = useRef(new RequestSequence());

  const guard = useCallback(async (work: () => Promise<void>): Promise<void> => {
    try {
      await work();
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  /** Fetches the projects list; a response older than the newest request is returned but not applied. */
  const fetchProjectsLatest = useCallback(async (): Promise<ProjectInfo[]> => {
    const isLatest = sequences.current.begin("projects");
    const projects = await fetchProjects();
    if (isLatest()) dispatch({ type: "projects", projects });
    return projects;
  }, []);

  const fetchRunsLatest = useCallback(async (): Promise<void> => {
    const isLatest = sequences.current.begin("runs");
    const runs = await fetchRuns(project);
    if (isLatest()) dispatch({ type: "runs", runs });
  }, [project]);

  const fetchTasksLatest = useCallback(async (slug: string): Promise<void> => {
    const isLatest = sequences.current.begin(`tasks:${slug}`);
    const tasks = await fetchProjectTasks(slug);
    if (isLatest()) dispatch({ type: "tasks", slug, tasks });
  }, []);

  /** Loads the build status; it is a hint, so a failure (or a daemon without the route) leaves it unset and raises no banner. */
  const loadBuild = useCallback(async (): Promise<void> => {
    const isLatest = sequences.current.begin("build");
    try {
      const build = await fetchFactorydStatus();
      if (isLatest()) dispatch({ type: "build", build: build ?? null });
    } catch {
      if (isLatest()) dispatch({ type: "build", build: null });
    }
  }, []);

  const loadTasks = useCallback((slug: string) => guard(() => fetchTasksLatest(slug)), [guard, fetchTasksLatest]);
  const loadRuns = useCallback(() => guard(fetchRunsLatest), [guard, fetchRunsLatest]);
  const loadProjects = useCallback(() => guard(async () => void (await fetchProjectsLatest())), [guard, fetchProjectsLatest]);

  const loadAll = useCallback(
    () =>
      guard(async () => {
        const all = await fetchProjectsLatest();
        const shown = project === undefined ? all : all.filter((p) => p.slug === project);
        await Promise.all([loadBuild(), fetchRunsLatest(), ...shown.map((p) => fetchTasksLatest(p.slug))]);
      }),
    [guard, project, loadBuild, fetchProjectsLatest, fetchRunsLatest, fetchTasksLatest],
  );

  useEffect(() => {
    let loadedOnce = false;
    const messages: Record<string, (event: MessageEvent) => void> = {
      run: (event) => {
        const msg = parse<RunMessage>(event);
        const result = applyRunMessage(stateRef.current, msg);
        dispatch({ type: "replace", update: (s) => applyRunMessage(s, msg).state });
        if (!result.known) {
          void loadRuns();
          void loadTasks(msg.projectSlug);
        } else if (msg.state === AWAITING_HUMAN_STATE) {
          // The message carries no question text; the task list does.
          void loadTasks(msg.projectSlug);
        }
      },
      step: (event) => {
        const msg = parse<StepMessage>(event);
        dispatch({ type: "replace", update: (s) => applyStepMessage(s, msg) });
        if (stepChangesCost(msg)) void loadRuns();
      },
      event: (event) => {
        const msg = parse<EventMessage>(event);
        if (msg.projectSlug !== null) void loadTasks(msg.projectSlug);
        else for (const slug of Object.keys(stateRef.current.tasks)) void loadTasks(slug);
      },
      project: () => void loadProjects(),
      factoryd: (event) => dispatch({ type: "build", build: parse<FactorydMessage>(event).build }),
    };
    // The first load happens when the stream opens, so changes between load and subscription are not
    // missed; if the stream cannot open at all, the first error triggers a plain load instead.
    const stop = openStream(
      () => new EventSource(withProject(EVENTS_PATH, project), { withCredentials: true }),
      {
        onOpen: () => {
          loadedOnce = true;
          void loadAll();
        },
        onReconnecting: () => {
          setError("Live updates disconnected; reconnecting");
          if (!loadedOnce) {
            loadedOnce = true;
            void loadAll();
          }
        },
        onClosed: (retryInMs) => {
          setError(SIGN_IN_AGAIN_MESSAGE(retryInMs));
          if (!loadedOnce) {
            loadedOnce = true;
            void loadAll();
          }
        },
        messages,
      },
    );
    return stop;
  }, [project, loadAll, loadRuns, loadTasks, loadProjects]);

  const refreshTasks = useCallback((slug: string): void => void loadTasks(slug), [loadTasks]);
  return { state, error, refreshTasks };
}

/** The current time, refreshed every `intervalMs`, so elapsed times of active runs tick. */
export function useNow(intervalMs: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/** Like useNow, but ticks only while `enabled`, so idle boards run no timer. */
export function useNowWhile(enabled: boolean, intervalMs: number): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [enabled, intervalMs]);
  return now;
}
