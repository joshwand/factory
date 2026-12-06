import { formatCost, formatDuration, runElapsedMs } from "../lib/format.js";
import { filterRuns, isActive, needsHuman, sortRuns, stateLabel } from "../lib/runs.js";
import type { RunSummary } from "../lib/types.js";
import { Link } from "../lib/useRoute.js";

function RunRow(props: { run: RunSummary; now: number }) {
  const { run, now } = props;
  const waiting = needsHuman(run.state);
  return (
    <tr className={waiting ? "row-needs-you" : undefined}>
      <td>
        <span className="chip chip-project">{run.projectSlug}</span>
      </td>
      <td>
        <Link to={{ page: "task", project: run.projectSlug, taskId: run.taskId }}>{run.taskId}</Link>
        <span className="muted"> run {run.runNumber}</span>
      </td>
      <td>
        <span className={`chip ${waiting ? "chip-needs-you" : isActive(run.state) ? "chip-run" : "chip-done"}`}>
          {stateLabel(run)}
        </span>
      </td>
      <td>{run.currentStepRole ?? ""}</td>
      <td className="num">{formatDuration(runElapsedMs(run, now))}</td>
      <td className="num">{formatCost(run.costUsd)}</td>
    </tr>
  );
}

/** Active runs first, then recent finished ones, with elapsed time computed from `now` for active runs. */
export function RunsView(props: { runs: RunSummary[] | null; project: string | undefined; now: number }) {
  if (props.runs === null) return <p className="muted">Loading</p>;
  const runs = sortRuns(filterRuns(props.runs, props.project));
  if (runs.length === 0) return <p className="muted">No runs yet</p>;
  return (
    <table className="runs">
      <thead>
        <tr>
          <th>Project</th>
          <th>Task</th>
          <th>State</th>
          <th>Step</th>
          <th className="num">Elapsed</th>
          <th className="num">Cost</th>
        </tr>
      </thead>
      <tbody>
        {runs.map((run) => (
          <RunRow key={run.id} run={run} now={props.now} />
        ))}
      </tbody>
    </table>
  );
}
