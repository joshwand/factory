import { type NeedsYouItem, stateLabel } from "../lib/runs.js";
import { Link } from "../lib/useRoute.js";

/** The strip at the top of the board listing every run that waits on the human. */
export function NeedsYou(props: { items: NeedsYouItem[] }) {
  if (props.items.length === 0) return null;
  return (
    <section className="needs-you" aria-label="Needs you">
      <h2>Needs you ({props.items.length})</h2>
      <ul>
        {props.items.map(({ projectSlug, task, run }) => (
          <li key={`${projectSlug}/${task.taskId}`}>
            <Link to={{ page: "task", project: projectSlug, taskId: task.taskId }}>{task.taskId}</Link>
            <span className="chip chip-project">{projectSlug}</span>
            <span className="chip chip-needs-you">{stateLabel(run.state)}</span>
            <span>{task.title}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
