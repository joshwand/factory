import { useState } from "react";
import { DEFAULT_SORT, DONE_COLUMN_LIMIT, SORT_LABELS, SORT_MODES, type SortMode, columnStatuses, groupIntoColumns } from "../lib/kanban.js";
import { needsYou } from "../lib/runs.js";
import { type DataState } from "../lib/state.js";
import type { ProjectInfo, TaskItem } from "../lib/types.js";
import { projectAlerts } from "../lib/warnings.js";
import { Link, navigate } from "../lib/useRoute.js";
import { Alerts } from "./Alerts.js";
import { NeedsYou } from "./NeedsYou.js";
import { TaskCard } from "./TaskCard.js";

/** Select in the board header that picks how cards are ordered within each column. */
function SortControl(props: { project: string | undefined; sort: SortMode }) {
  return (
    <label className="filter sort-control">
      Sort{" "}
      <select
        value={props.sort}
        onChange={(event) =>
          navigate({
            page: "board",
            ...(props.project === undefined ? {} : { project: props.project }),
            sort: event.target.value as SortMode,
          })
        }
      >
        {SORT_MODES.map((mode) => (
          <option key={mode} value={mode}>
            {SORT_LABELS[mode]}
          </option>
        ))}
      </select>
    </label>
  );
}

/** The columns of one project: a column per status, scrolling sideways when they do not fit. */
function Lane(props: { project: ProjectInfo; tasks: TaskItem[]; sort: SortMode; onAssigned?: (projectSlug: string) => void }) {
  const { project, tasks, sort } = props;
  const [expanded, setExpanded] = useState(false);
  const columns = groupIntoColumns(project, tasks, sort, expanded);
  return (
    <div className="lane" role="list">
      {columns.map((column) => {
        const isDone = !column.other && column.title === project.doneStatus;
        const hidden = column.tasks.length - column.visible.length;
        return (
          <section key={column.title} className={`column${column.other ? " column-other" : ""}`} role="listitem" aria-label={column.title}>
            <h3>
              {column.title} <span className="muted">{column.tasks.length}</span>
            </h3>
            <ul className="cards">
              {column.visible.map((task) => (
                <TaskCard key={task.taskId} projectSlug={project.slug} task={task} showStatus={column.other} doneStatus={project.doneStatus} triggerAssignee={project.triggerAssignee} onAssigned={props.onAssigned} />
              ))}
            </ul>
            {isDone && (hidden > 0 || expanded) && column.tasks.length > DONE_COLUMN_LIMIT ? (
              <button type="button" className="show-more" onClick={() => setExpanded(!expanded)}>
                {expanded ? "Show fewer" : `Show all ${column.tasks.length}`}
              </button>
            ) : null}
          </section>
        );
      })}
    </div>
  );
}

/** A lane whose columns come from the project's statuses, or from its tasks' statuses with a note when those are unknown. */
function KnownLane(props: { project: ProjectInfo; tasks: TaskItem[]; sort: SortMode; onAssigned?: (projectSlug: string) => void }) {
  const { project, tasks, sort } = props;
  const { statuses, known } = columnStatuses(project, tasks);
  return (
    <>
      {known ? null : <p className="muted">Status order unknown (project config not loaded); columns follow the tasks' statuses.</p>}
      <Lane project={{ ...project, statuses }} tasks={tasks} sort={sort} onAssigned={props.onAssigned} />
    </>
  );
}

function ProjectSection(props: { project: ProjectInfo; tasks: TaskItem[] | undefined; sort: SortMode; onAssigned?: (projectSlug: string) => void }) {
  const { project, tasks, sort } = props;
  const alerts = projectAlerts(project);
  const hasProblem = alerts.some((a) => a.severity !== "info");
  return (
    <section className={`project${hasProblem ? " project-warn" : ""}`}>
      <h2>
        <Link to={{ page: "board", project: project.slug, ...(sort === DEFAULT_SORT ? {} : { sort }) }}>{project.slug}</Link>
        <span className="muted"> {project.openRuns.total} open runs</span>
      </h2>
      <Alerts alerts={alerts} />
      {tasks === undefined ? (
        <p className="muted">Loading tasks</p>
      ) : !project.enabled || tasks.length === 0 ? (
        <p className="muted">No tasks</p>
      ) : (
        <KnownLane project={project} tasks={tasks} sort={sort} onAssigned={props.onAssigned} />
      )}
    </section>
  );
}

/** The landing page: the Needs you strip, then a kanban lane for every project (or the filtered one). */
export function Board(props: { state: DataState; project: string | undefined; sort?: SortMode; onReplied?: (projectSlug: string) => void }) {
  const { state, project } = props;
  const sort = props.sort ?? DEFAULT_SORT;
  if (state.projects === null) return <p className="muted">Loading</p>;
  const shown = project === undefined ? state.projects : state.projects.filter((p) => p.slug === project);
  if (project !== undefined && shown.length === 0) return <p className="error">{`No project named ${project}`}</p>;
  if (shown.length === 0) return <p className="muted">No projects configured</p>;
  const shownTasks = Object.fromEntries(shown.map((p) => [p.slug, state.tasks[p.slug] ?? []]));
  return (
    <div className="board">
      <div className="board-header">
        <SortControl project={project} sort={sort} />
      </div>
      <NeedsYou items={needsYou(shownTasks)} onReplied={props.onReplied} />
      {shown.map((p) => (
        <ProjectSection key={p.slug} project={p} tasks={state.tasks[p.slug]} sort={sort} onAssigned={props.onReplied} />
      ))}
    </div>
  );
}
