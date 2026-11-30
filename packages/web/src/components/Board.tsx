import { needsYou } from "../lib/runs.js";
import { type DataState, sortTasksById } from "../lib/state.js";
import type { ProjectInfo, TaskItem } from "../lib/types.js";
import { projectAlerts } from "../lib/warnings.js";
import { Link } from "../lib/useRoute.js";
import { Alerts } from "./Alerts.js";
import { NeedsYou } from "./NeedsYou.js";
import { TaskCard } from "./TaskCard.js";

function ProjectSection(props: { project: ProjectInfo; tasks: TaskItem[] | undefined }) {
  const { project, tasks } = props;
  const alerts = projectAlerts(project);
  const hasProblem = alerts.some((a) => a.severity !== "info");
  return (
    <section className={`project${hasProblem ? " project-warn" : ""}`}>
      <h2>
        <Link to={{ page: "board", project: project.slug }}>{project.slug}</Link>
        <span className="muted"> {project.openRuns.total} open runs</span>
      </h2>
      <Alerts alerts={alerts} />
      {tasks === undefined ? (
        <p className="muted">Loading tasks</p>
      ) : tasks.length === 0 ? (
        <p className="muted">No factory tasks</p>
      ) : (
        <ul className="cards">
          {sortTasksById(tasks).map((task) => (
            <TaskCard key={task.taskId} projectSlug={project.slug} task={task} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** The landing page: the Needs you strip, then every project (or the filtered one) with alerts and task cards. */
export function Board(props: { state: DataState; project: string | undefined }) {
  const { state, project } = props;
  if (state.projects === null) return <p className="muted">Loading</p>;
  const shown = project === undefined ? state.projects : state.projects.filter((p) => p.slug === project);
  if (project !== undefined && shown.length === 0) return <p className="error">{`No project named ${project}`}</p>;
  if (shown.length === 0) return <p className="muted">No projects configured</p>;
  const shownTasks = Object.fromEntries(shown.map((p) => [p.slug, state.tasks[p.slug] ?? []]));
  return (
    <div className="board">
      <NeedsYou items={needsYou(shownTasks)} />
      {shown.map((p) => (
        <ProjectSection key={p.slug} project={p} tasks={state.tasks[p.slug]} />
      ))}
    </div>
  );
}
