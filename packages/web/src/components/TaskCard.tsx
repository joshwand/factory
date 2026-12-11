import { ApproveAction } from "./ApproveActions.js";
import { BlockedActions } from "./BlockedActions.js";
import { isAssignedToFactory } from "../lib/assignee.js";
import { formatCost } from "../lib/format.js";
import { priorityBadge } from "../lib/kanban.js";
import { isWorking, needsHuman, runChipClass, stateLabel } from "../lib/runs.js";
import type { TaskItem } from "../lib/types.js";
import { Link } from "../lib/useRoute.js";
import { FactoryChip } from "./TaskParts.js";

/** One task: id, title, project label, priority badge (high or medium), an @factory chip when assigned to factory, status (only when asked, since the column names it), hold, and the open run's state and step. A working run gets a teal chip and left border, a run that waits on the human an orange chip and border, a queued run the blue chip. */
export function TaskCard(props: { projectSlug: string; task: TaskItem; showStatus?: boolean }) {
  const { task, projectSlug } = props;
  const run = task.openRun;
  const waiting = run !== null && needsHuman(run.state);
  const working = run !== null && isWorking(run.state);
  const priority = priorityBadge(task);
  return (
    <li className={`card${waiting ? " card-needs-you" : ""}${working ? " card-active" : ""}`}>
      <div className="card-head">
        <Link to={{ page: "task", project: projectSlug, taskId: task.taskId }} className="task-id">
          {task.taskId}
        </Link>
        <span className="chip chip-project">{projectSlug}</span>
        {priority ? <span className={`chip chip-priority-${priority}`}>{priority}</span> : null}
        {isAssignedToFactory(task.assignees) ? <FactoryChip /> : null}
        {props.showStatus ? <span className="chip chip-status">{task.status}</span> : null}
      </div>
      <div className="card-title">{task.title}</div>
      {run ? (
        <div className="card-run">
          <span className={`chip ${runChipClass(run.state)}`}>{stateLabel(run)}</span>
          {run.currentStepRole ? <span className="muted">{`step: ${run.currentStepRole}`}</span> : null}
          <span className="muted">run {run.runNumber}</span>
          {run.targetBranch ? <span className="chip chip-target" title="Branch this run merges into">{`into ${run.targetBranch}`}</span> : null}
          <span className="muted">{formatCost(run.costUsd)}</span>
        </div>
      ) : null}
      {run ? <BlockedActions runId={run.id} state={run.state} reason={run.outcome} /> : null}
      {run ? <ApproveAction runId={run.id} state={run.state} openQuestion={run.openQuestion === true} /> : null}
      {task.hold ? (
        <div className="hold">
          Held ({task.hold.kind}): {task.hold.message}
        </div>
      ) : null}
    </li>
  );
}
