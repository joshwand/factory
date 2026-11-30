import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { EVENTS_PATH, fetchProjectTasks, fetchProjects, fetchRuns, withProject } from "./api.js";
import { type DataState, applyRunMessage, applyStepMessage, emptyState, stepChangesCost } from "./state.js";
import type { EventMessage, ProjectInfo, RunMessage, RunSummary, StepMessage, TaskItem } from "./types.js";

type Action =
  | { type: "projects"; projects: ProjectInfo[] }
  | { type: "tasks"; slug: string; tasks: TaskItem[] }
  | { type: "runs"; runs: RunSummary[] }
  | { type: "replace"; update: (state: DataState) => DataState };

function reduce(state: DataState, action: Action): DataState {
  switch (action.type) {
    case "projects":
      return { ...state, projects: action.projects };
    case "tasks":
      return { ...state, tasks: { ...state.tasks, [action.slug]: action.tasks } };
    case "runs":
      return { ...state, runs: action.runs };
    case "replace":
      return action.update(state);
  }
}

export interface FactoryData {
  state: DataState;
  /** The last API or stream failure, or undefined when the last load succeeded. */
  error: string | undefined;
}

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

  const guard = useCallback(async (work: () => Promise<void>): Promise<void> => {
    try {
      await work();
      setError(undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const loadTasks = useCallback(
    (slug: string) =>
      guard(async () => dispatch({ type: "tasks", slug, tasks: await fetchProjectTasks(slug) })),
    [guard],
  );

  const loadRuns = useCallback(
    () => guard(async () => dispatch({ type: "runs", runs: await fetchRuns(project) })),
    [guard, project],
  );

  const loadAll = useCallback(
    () =>
      guard(async () => {
        const all = await fetchProjects();
        const shown = project === undefined ? all : all.filter((p) => p.slug === project);
        dispatch({ type: "projects", projects: all });
        dispatch({ type: "runs", runs: await fetchRuns(project) });
        await Promise.all(
          shown.map(async (p) => dispatch({ type: "tasks", slug: p.slug, tasks: await fetchProjectTasks(p.slug) })),
        );
      }),
    [guard, project],
  );

  useEffect(() => {
    void loadAll();
    const source = new EventSource(withProject(EVENTS_PATH, project), { withCredentials: true });
    let hadError = false;

    source.addEventListener("open", () => {
      if (hadError) void loadAll();
      hadError = false;
    });
    source.addEventListener("error", () => {
      hadError = true;
      setError("Live updates disconnected; reconnecting");
    });
    source.addEventListener("run", (event) => {
      const msg = parse<RunMessage>(event as MessageEvent);
      const result = applyRunMessage(stateRef.current, msg);
      dispatch({ type: "replace", update: (s) => applyRunMessage(s, msg).state });
      if (!result.known) {
        void loadRuns();
        void loadTasks(msg.projectSlug);
      }
    });
    source.addEventListener("step", (event) => {
      const msg = parse<StepMessage>(event as MessageEvent);
      dispatch({ type: "replace", update: (s) => applyStepMessage(s, msg) });
      if (stepChangesCost(msg)) void loadRuns();
    });
    source.addEventListener("event", (event) => {
      const msg = parse<EventMessage>(event as MessageEvent);
      if (msg.projectSlug !== null) void loadTasks(msg.projectSlug);
      else for (const slug of Object.keys(stateRef.current.tasks)) void loadTasks(slug);
    });
    return () => source.close();
  }, [project, loadAll, loadRuns, loadTasks]);

  return { state, error };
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
