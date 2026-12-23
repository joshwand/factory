import { StatementInspector } from "./StatementInspector.js";
import { ApproveAction, MergeStatus } from "./ApproveActions.js";
import { BlockedActions } from "./BlockedActions.js";
import { ResolveConflictsAction } from "./ResolveConflictsAction.js";
import { ReviewActions } from "./ReviewActions.js";
import { useCallback, useEffect, useRef, useState } from "react";
import { TaskToc } from "./TaskToc.js";
import { ApiError, type AssignToFactoryResponse, fetchRun, fetchTask } from "../lib/api.js";
import type { DataState } from "../lib/state.js";
import type { Route } from "../lib/route.js";
import { routePath } from "../lib/route.js";
import { AWAITING_PLAN_STATE, DONE_STATE, canResolveConflicts, isActive } from "../lib/runs.js";
import type { QuestionRecord, RunResponse, RunSummary, TaskResponse } from "../lib/types.js";
import { isAssignedToFactory } from "../lib/assignee.js";
import { AssignToFactoryAction } from "./AssignToFactoryAction.js";
import { resolveEvidencePath } from "../lib/evidence.js";
import { Link } from "../lib/useRoute.js";
import { PLAN_HEADING, PlanActions, PlanView } from "./PlanReview.js";
import { ArtifactViewer } from "./ArtifactViewer.js";
import { DecisionHistory, FactoryChip, NO_RUNS_MESSAGE, RunFacts, QuestionHistory, QuestionList, ResumeNotice, RunsList, StepTimeline, TaskDetailSections, runRoute } from "./TaskParts.js";
import { DiffView } from "./DiffView.js";
import { EvidencePanel } from "./EvidencePanel.js";

const HTTP_NOT_FOUND = 404;
export const BREADCRUMB_NAV_LABEL = "Breadcrumb";

type TaskRoute = Extract<Route, { page: "task" }>;

type Loaded<T> =
  | { kind: "loading" }
  | { kind: "error"; message: string; status: number }
  | { kind: "ready"; data: T; /** Set when a background refetch failed; `data` is the last good copy. */ refreshError?: string };

export const NOT_AN_EVIDENCE_FILE_MESSAGE = "Not an evidence file";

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

/**
 * A value that changes when a run of this task is added or changes state. It drives the
 * task refetch (which runs the Backlog CLI on the server), so step and cost updates do not.
 */
export function taskRunsKey(state: DataState, project: string, taskId: string): string {
  return (state.runs ?? [])
    .filter((r) => r.projectSlug === project && r.taskId === taskId)
    .map((r) => `${r.id}:${r.state}`)
    .join("|");
}

/** The questions of the loaded run, or none while it is not the shown run (right after switching runs). */
export function shownRunQuestions(shownId: number | undefined, data: RunResponse): QuestionRecord[] {
  return shownId !== undefined && data.run.id === shownId ? (data.questions ?? []) : [];
}

/** Reload key for the shown run's evidence and diff: its state and highest step id. */
export function runContentKey(state: DataState, runId: number, fallbackState: string): string {
  const live = state.runs?.find((r) => r.id === runId);
  return `${live?.state ?? fallbackState}:${state.highestStepId[runId] ?? 0}`;
}

/**
 * Loads a resource and reloads it when `key` changes. The previous data stays visible while
 * reloading and after a failed reload (then `refreshError` is set). Results of superseded
 * requests, including those for a `load` that has since become undefined, are dropped.
 */
function useLoaded<T>(load: (() => Promise<T>) | undefined, key: string): [Loaded<T>, () => void] {
  const [state, setState] = useState<Loaded<T>>({ kind: "loading" });
  const [reloads, setReloads] = useState(0);
  const keyRef = useRef<string | undefined>(undefined);
  const latest = useRef(0);
  useEffect(() => {
    const sequence = ++latest.current;
    if (load === undefined) {
      keyRef.current = undefined;
      setState({ kind: "loading" });
      return;
    }
    if (keyRef.current !== undefined && keyRef.current.split("#")[0] !== key.split("#")[0]) setState({ kind: "loading" });
    keyRef.current = key;
    load().then(
      (data) => {
        if (sequence === latest.current) setState({ kind: "ready", data });
      },
      (error: unknown) => {
        if (sequence !== latest.current) return;
        const status = error instanceof ApiError ? error.status : 0;
        const message = error instanceof Error ? error.message : String(error);
        setState((previous) => (previous.kind === "ready" ? { ...previous, refreshError: message } : { kind: "error", status, message }));
      },
    );
    // `load` is rebuilt every render; `key` and `reloads` say when to reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, reloads, load === undefined]);
  /** Refetches the current key, keeping the shown data until the fresh copy arrives. */
  const reload = useCallback((): void => setReloads((count) => count + 1), []);
  return [state, reload];
}

export function Header(props: {
  project: string;
  taskId: string;
  task?: TaskResponse;
  /** The project's done status; the Assign to factory button is offered only when the task is elsewhere. */
  doneStatus?: string | null;
  triggerAssignee?: string | null;
  /** Called after an assignment is accepted, so the page reloads the task. */
  onAssigned?: (response: AssignToFactoryResponse) => void;
}) {
  const { project, taskId, task } = props;
  // Shows the new assignment until the reloaded task carries it; a held write has not changed the task yet.
  const [assigned, setAssigned] = useState<(AssignToFactoryResponse & { updatedAt: number }) | null>(null);
  // The response only stands in until the reloaded task differs from the one that was assigned.
  const shown = task && assigned !== null && !assigned.held && assigned.updatedAt === task.task.updatedAt ? { assignees: assigned.assignees, status: assigned.status } : task?.task;
  return (
    <header className="task-header">
      <nav aria-label={BREADCRUMB_NAV_LABEL} className="breadcrumbs">
        <ol>
          <li><Link to={{ page: "board" }}>Board</Link></li>
          <li><Link to={{ page: "board", project }}>{project}</Link></li>
          <li aria-current="page">{taskId}</li>
        </ol>
      </nav>
      <h2>
        {taskId}
        {task ? <> {task.task.title}</> : null}
        {task && shown ? <span className="chip">{shown.status}</span> : null}
        {task && shown && isAssignedToFactory(shown.assignees, props.triggerAssignee) ? <FactoryChip /> : null}
      </h2>
      {task && shown ? (
        <AssignToFactoryAction
          project={project}
          taskId={taskId}
          status={shown.status}
          assignees={shown.assignees}
          doneStatus={props.doneStatus}
          triggerAssignee={props.triggerAssignee}
          taskVersion={task.task.updatedAt}
          hasOpenRun={(task.runs ?? []).some((r) => isActive(r.state))}
          onDone={(response) => {
            setAssigned({ ...response, updatedAt: task.task.updatedAt });
            props.onAssigned?.(response);
          }}
        />
      ) : null}
      {task?.hold ? <p className="warning">On hold: {task.hold.message}</p> : null}
    </header>
  );
}

/** The feature branch of a parent's own run and the parent's subtasks with their status; nothing for a task without subtasks. */
export function FeatureSection(props: { featureBranch: string | null; subtasks: readonly { id: string; title: string; status: string }[]; project: string }) {
  const { featureBranch, subtasks, project } = props;
  if (subtasks.length === 0 && featureBranch === null) return null;
  return (
    <section className="task-section">
      <h3>Subtasks</h3>
      {featureBranch !== null ? <p>Feature branch: <code>{featureBranch}</code></p> : null}
      <ul className="subtask-list">
        {subtasks.map((s) => (
          <li key={s.id}>
            <Link to={{ page: "task", project, taskId: s.id }}>{s.id}</Link> {s.title} <span className="chip">{s.status}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export interface TaskPageProps {
  route: TaskRoute;
  state: DataState;
  now: number;
}

/** The task page: header, runs, questions, evidence, task detail, step timeline, decisions and diff. */
export function TaskPage({ route, state, now }: TaskPageProps) {
  const { project, taskId } = route;
  const liveKey = taskLiveKey(state, project, taskId);
  const [task, reloadTask] = useLoaded(() => fetchTask(project, taskId), `${project}/${taskId}#${taskRunsKey(state, project, taskId)}`);
  const runs = task.kind === "ready" ? task.data.runs : [];
  const shown = pickShownRun(runs, route.run);
  const [runData, reloadRun] = useLoaded<RunResponse>(
    shown === undefined ? undefined : () => fetchRun(shown.id),
    `${shown?.id ?? "none"}#${liveKey}`,
  );

  const contentRef = useRef<HTMLDivElement>(null);
  const shownIdRef = useRef<number | undefined>(undefined);
  shownIdRef.current = shown?.id;
  /** After a reply is accepted, refetches the shown run unless the reply belongs to a run no longer shown. */
  const onReplied = useCallback((updated: RunResponse): void => {
    if (updated.run.id === shownIdRef.current) reloadRun();
  }, [reloadRun]);

  const shownRunParam = shown !== undefined && shown.id === route.run ? shown.id : undefined;
  const artifactHref = useCallback(
    (path: string): string => routePath({ ...runRoute(route, shownRunParam), artifact: path }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [project, taskId, shownRunParam],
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
  const shownRun = shown === undefined ? undefined : runData.kind === "ready" ? runData.data.run : shown;
  const base: TaskRoute = runRoute(route, undefined);
  const shownRoute: TaskRoute = shown !== undefined && shown.id === route.run ? { ...base, run: shown.id } : base;
  const backHref = routePath(shownRoute);
  const artifactPath = route.artifact === undefined ? null : resolveEvidencePath(route.artifact);
  const contentKey = shown === undefined ? "" : runContentKey(state, shown.id, shown.state);
  return (
    <div className="task-page">
      <Header
        project={project}
        taskId={taskId}
        task={data}
        doneStatus={state.projects?.find((p) => p.slug === project)?.doneStatus}
        triggerAssignee={state.projects?.find((p) => p.slug === project)?.triggerAssignee}
        onAssigned={() => reloadTask()}
      />
      <div className="task-layout">
      <TaskToc contentRef={contentRef} />
      <div className="task-content" ref={contentRef}>
      <section className="task-section">
        <h3>Run</h3>
        {shown === undefined ? <p className="muted">{NO_RUNS_MESSAGE}</p> : <RunFacts run={runData.kind === "ready" ? runData.data.run : shown} now={now} steps={runData.kind === "ready" ? runData.data.steps : undefined} />}
        {shown && <Link to={{ ...base, run: shown.id, statement: "all" }}>Statements</Link>}
        {shownRun !== undefined ? <BlockedActions runId={shownRun.id} state={shownRun.state} reason={shownRun.outcome} onDone={() => reloadRun()} /> : null}
        {shownRun !== undefined ? <ResumeNotice resumes={runData.kind === "ready" ? runData.data.resumes : undefined} state={shownRun.state} /> : null}
        {shownRun !== undefined ? <ApproveAction runId={shownRun.id} state={shownRun.state} openQuestion={shownRun.openQuestion === true} onDone={() => reloadRun()} /> : null}
        {shownRun !== undefined ? <ReviewActions key={shownRun.id} runId={shownRun.id} state={shownRun.state} openQuestion={shownRun.openQuestion === true} onDone={() => reloadRun()} /> : null}
        {shownRun !== undefined ? <PlanActions key={shownRun.id} runId={shownRun.id} state={shownRun.state} onDone={() => reloadRun()} /> : null}
        {shownRun !== undefined ? (
          <ResolveConflictsAction
            key={`resolve-${shownRun.id}`}
            runId={shownRun.id}
            visible={canResolveConflicts(shownRun.state, shownRun.openQuestion === true, runData.kind === "ready" ? runData.data.merge : undefined, runData.kind === "ready" ? runData.data.steps : undefined)}
            onDone={() => reloadRun()}
          />
        ) : null}
        {shownRun !== undefined ? <MergeStatus state={shownRun.state} merge={runData.kind === "ready" ? runData.data.merge : undefined} steps={runData.kind === "ready" ? runData.data.steps : undefined} testLogHref={artifactHref} /> : null}
        {task.refreshError !== undefined ? <p className="error">Could not refresh the task: {task.refreshError}</p> : null}
        {runData.kind === "ready" && runData.refreshError !== undefined ? <p className="error">Could not refresh the run: {runData.refreshError}</p> : null}
        {runs.length > 1 ? <RunsList runs={runs} shownId={shown?.id} base={base} /> : null}
      </section>
      {shown && route.run === shown.id && route.statement &&
        <StatementInspector key={shown.id} route={{ ...base, run: shown.id }} selected={route.statement} reloadKey={contentKey} />}
      {shownRun?.state === AWAITING_PLAN_STATE && runData.kind === "ready" && runData.data.run.id === shown?.id && runData.data.plan ? (
        <section className="task-section">
          <h3>{PLAN_HEADING}</h3>
          <PlanView plan={runData.data.plan} />
        </section>
      ) : null}
      {runData.kind === "ready" && shownRunQuestions(shown?.id, runData.data).length > 0 ? (
        <section className="task-section">
          <QuestionList key={runData.data.run.id} onReplied={onReplied} runId={runData.data.run.id} runState={runData.data.run.state} questions={shownRunQuestions(shown?.id, runData.data)} />
        </section>
      ) : null}
      {shown !== undefined ? (
        <>
          <section className="task-section">
            <h3>{route.artifact === undefined ? "Evidence" : "Artifact"}</h3>
            {route.artifact === undefined ? (
              <EvidencePanel taskRoute={{ ...base, run: shown.id }} runId={shown.id} artifactHref={artifactHref} reloadKey={contentKey} />
            ) : artifactPath === null ? (
              <p className="error">{NOT_AN_EVIDENCE_FILE_MESSAGE}</p>
            ) : (
              <ArtifactViewer runId={shown.id} path={artifactPath} backHref={backHref} />
            )}
          </section>
        </>
      ) : null}
      <FeatureSection featureBranch={shownRun?.featureBranch ?? null} subtasks={data.subtasks ?? []} project={project} />
      <TaskDetailSections detail={data.detail} detailError={data.detailError} />
      {shown !== undefined ? (
        <>
          <section className="task-section">
            <h3>Steps</h3>
            {runData.kind === "ready" ? <StepTimeline steps={runData.data.steps} now={now} /> : runData.kind === "error" ? <p className="error">{runData.message}</p> : <p className="muted">Loading steps...</p>}
          </section>
          {runData.kind === "ready" && shownRunQuestions(shown.id, runData.data).some((q) => !q.open) ? (
            <section className="task-section">
              <h3>Questions</h3>
              <QuestionHistory runState={runData.data.run.state} questions={shownRunQuestions(shown.id, runData.data)} />
            </section>
          ) : null}
          <section className="task-section">
            <h3>Decisions</h3>
            {runData.kind === "ready" ? <DecisionHistory decisions={runData.data.decisions} /> : <p className="muted">Loading decisions...</p>}
          </section>
          <section className="task-section">
            <h3>Diff</h3>
            <DiffView runId={shown.id} reloadKey={contentKey} branchRemoved={shownRun?.state === DONE_STATE && runData.kind === "ready" && runData.data.merge?.status === "merged"} />
          </section>
        </>
      ) : null}
      </div>
      </div>
    </div>
  );
}
