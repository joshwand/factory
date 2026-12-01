import { useEffect, useRef, useState } from "react";
import { ApiError, fetchRun, fetchTask } from "../lib/api.js";
import type { DataState } from "../lib/state.js";
import type { Route } from "../lib/route.js";
import { routePath } from "../lib/route.js";
import type { RunResponse, RunSummary, TaskResponse } from "../lib/types.js";
import { Link } from "../lib/useRoute.js";
import { ArtifactViewer } from "./ArtifactViewer.js";
import { DecisionHistory, NO_RUNS_MESSAGE, RunFacts, RunsList, StepTimeline, TaskDetailSections, runRoute } from "./TaskParts.js";
import { DiffView } from "./DiffView.js";
import { EvidencePanel } from "./EvidencePanel.js";

const HTTP_NOT_FOUND = 404;

type TaskRoute = Extract<Route, { page: "task" }>;

type Loaded<T> = { kind: "loading" } | { kind: "error"; message: string; status: number } | { kind: "ready"; data: T };

/** The run to show: the `?run=` one if it belongs to the task, else the one with the highest run number. */
export function pickShownRun(runs: RunSummary[], requested: number | undefined): RunSummary | undefined {
  const requestedRun = requested === undefined ? undefined : runs.find((r) => r.id === requested);
  if (requestedRun) return requestedRun;
  return runs.reduce<RunSummary | undefined>((best, r) => (best === undefined || r.runNumber > best.runNumber ? r : best), undefined);
}

/**
 * A value that changes whenever a stream message changes one of this task's runs (state,
 * outcome, cost, current step), used to trigger refetches of the task and the shown run.
 */
export function taskLiveKey(state: DataState, project: string, taskId: string): string {
  return (state.runs ?? [])
    .filter((r) => r.projectSlug === project && r.taskId === taskId)
    .map((r) => [r.id, r.state, r.outcome, r.updatedAt, r.costUsd, r.currentStepRole, state.highestStepId[r.id] ?? 0].join(":"))
    .join("|");
}

/** Loads a resource and reloads it when `key` changes; the previous data stays visible while reloading. */
function useLoaded<T>(load: (() => Promise<T>) | undefined, key: string): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>({ kind: "loading" });
  const keyRef = useRef<string | undefined>(undefined);
  const latest = useRef(0);
  useEffect(() => {
    if (load === undefined) return;
    const sequence = ++latest.current;
    if (keyRef.current !== undefined && keyRef.current.split("#")[0] !== key.split("#")[0]) setState({ kind: "loading" });
    keyRef.current = key;
    load().then(
      (data) => {
        if (sequence === latest.current) setState({ kind: "ready", data });
      },
      (error: unknown) => {
        if (sequence !== latest.current) return;
        const status = error instanceof ApiError ? error.status : 0;
        setState({ kind: "error", status, message: error instanceof Error ? error.message : String(error) });
      },
    );
    // `load` is rebuilt every render; `key` says when to reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

function Header(props: { project: string; taskId: string; task?: TaskResponse }) {
  const { project, taskId, task } = props;
  return (
    <header className="task-header">
      <h2>
        {taskId}
        {task ? <> {task.task.title}</> : null} <span className="chip chip-project">{project}</span>
        {task ? <span className="chip">{task.task.status}</span> : null}
      </h2>
      {task?.hold ? <p className="warning">On hold: {task.hold.message}</p> : null}
      <Link to={{ page: "board", project }}>Back to the {project} board</Link>
    </header>
  );
}

export interface TaskPageProps {
  route: TaskRoute;
  state: DataState;
  now: number;
}

/** The task page: header, runs, evidence, diff, task detail, step timeline and decisions. */
export function TaskPage({ route, state, now }: TaskPageProps) {
  const { project, taskId } = route;
  const liveKey = taskLiveKey(state, project, taskId);
  const task = useLoaded(() => fetchTask(project, taskId), `${project}/${taskId}#${liveKey}`);
  const runs = task.kind === "ready" ? task.data.runs : [];
  const shown = pickShownRun(runs, route.run);
  const runData = useLoaded<RunResponse>(
    shown === undefined ? undefined : () => fetchRun(shown.id),
    `${shown?.id ?? "none"}#${liveKey}`,
  );

  if (task.kind === "loading") {
    return (
      <div>
        <Header project={project} taskId={taskId} />
        <p className="muted">Loading task...</p>
      </div>
    );
  }
  if (task.kind === "error") {
    return (
      <div>
        <Header project={project} taskId={taskId} />
        {task.status === HTTP_NOT_FOUND ? (
          <p className="error">
            No task {taskId} in {project}. <Link to={{ page: "board", project }}>Back to the board</Link>
          </p>
        ) : (
          <p className="error">{task.message}</p>
        )}
      </div>
    );
  }

  const { data } = task;
  const base: TaskRoute = runRoute(route, undefined);
  const shownRoute: TaskRoute = shown !== undefined && shown.id === route.run ? { ...base, run: shown.id } : base;
  const backHref = routePath(shownRoute);
  return (
    <div className="task-page">
      <Header project={project} taskId={taskId} task={data} />
      <section className="task-section">
        <h3>Run</h3>
        {shown === undefined ? <p className="muted">{NO_RUNS_MESSAGE}</p> : <RunFacts run={runData.kind === "ready" ? runData.data.run : shown} now={now} />}
        {runs.length > 1 ? <RunsList runs={runs} shownId={shown?.id} base={base} /> : null}
      </section>
      {shown !== undefined ? (
        <>
          <section className="task-section">
            <h3>{route.artifact === undefined ? "Evidence" : "Artifact"}</h3>
            {route.artifact === undefined ? (
              <EvidencePanel
                runId={shown.id}
                artifactHref={(path) => routePath({ ...shownRoute, artifact: path })}
              />
            ) : (
              <ArtifactViewer runId={shown.id} path={route.artifact} backHref={backHref} />
            )}
          </section>
          <section className="task-section">
            <h3>Diff</h3>
            <DiffView runId={shown.id} />
          </section>
        </>
      ) : null}
      <TaskDetailSections detail={data.detail} detailError={data.detailError} />
      {shown !== undefined ? (
        <>
          <section className="task-section">
            <h3>Steps</h3>
            {runData.kind === "ready" ? <StepTimeline steps={runData.data.steps} /> : runData.kind === "error" ? <p className="error">{runData.message}</p> : <p className="muted">Loading steps...</p>}
          </section>
          <section className="task-section">
            <h3>Decisions</h3>
            {runData.kind === "ready" ? <DecisionHistory decisions={runData.data.decisions} /> : <p className="muted">Loading decisions...</p>}
          </section>
        </>
      ) : null}
    </div>
  );
}
