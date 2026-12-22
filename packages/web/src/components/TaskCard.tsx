import { ApproveAction } from "./ApproveActions.js";
import { BlockedActions } from "./BlockedActions.js";
import { queuePositionText, statusTicks } from "../lib/status.js";
import { StatusPill } from "./StatusPill.js";
import { isAssignedToFactory } from "../lib/assignee.js";
import { formatCost } from "../lib/format.js";
import { priorityBadge } from "../lib/kanban.js";
import { canResolveConflictsFromStatus, isWorking, needsHuman, runChipClass, stateLabel } from "../lib/runs.js";
import type { TaskItem } from "../lib/types.js";
import { useNowWhile } from "../lib/useFactoryData.js";
import { Link } from "../lib/useRoute.js";
import { ResolveConflictsAction } from "./ResolveConflictsAction.js";
import { FactoryChip } from "./TaskParts.js";

const CLOCK_TICK_MS = 1000;

/** One task: id, title, priority badge (high or medium), an @factory chip when assigned to factory, status (only when asked, since the column names it), hold, and the open run's state and step. A run with a status shows it as a pill (the state chip when the daemon sends none). A working run gets a teal pill and left border; a run that waits on the human or is blocked gets an orange card border (a blocked run's pill is red); a queued run gets a grey pill. Elapsed and waiting times tick once a second while the pill shows one. */
export function TaskCard(props: { projectSlug: string; task: TaskItem; showStatus?: boolean }) {
  const { task, projectSlug } = props;
  const run = task.openRun;
  const waiting = run !== null && needsHuman(run.state);
  const working = run !== null && isWorking(run.state);
  const priority = priorityBadge(task);
  const status = run?.status;
  const now = useNowWhile(statusTicks(status), CLOCK_TICK_MS);
  return (
    <li className={`card${waiting ? " card-needs-you" : ""}${working ? " card-active" : ""}`}>
      <div className="card-head">
        <Link to={{ page: "task", project: projectSlug, taskId: task.taskId }} className="task-id">
          {task.taskId}
        </Link>
        {priority ? <span className={`chip chip-priority-${priority}`}>{priority}</span> : null}
        {isAssignedToFactory(task.assignees) ? <FactoryChip /> : null}
        {props.showStatus ? <span className="chip chip-status">{task.status}</span> : null}
      </div>
      <div className="card-title">{task.title}</div>
      {run ? (
        <div className="card-run">
          {status ? <StatusPill status={status} now={now} /> : <span className={`chip ${runChipClass(run.state)}`}>{stateLabel(run)}</span>}
          {status?.kind === "queued" && queuePositionText(run.queuePosition) ? <span className="muted">{queuePositionText(run.queuePosition)}</span> : null}
          {run.currentStepRole && status?.kind !== "working" ? <span className="muted">{`step: ${run.currentStepRole}`}</span> : null}
          <span className="muted">run {run.runNumber}</span>
          {run.targetBranch ? <span className="chip chip-target" title="Branch this run merges into">{`into ${run.targetBranch}`}</span> : null}
          <span className="muted">{formatCost(run.costUsd)}</span>
        </div>
      ) : null}
      {run ? <BlockedActions runId={run.id} state={run.state} reason={run.outcome} /> : null}
      {run ? <ApproveAction runId={run.id} state={run.state} openQuestion={run.openQuestion === true} /> : null}
      {run ? <ResolveConflictsAction runId={run.id} visible={canResolveConflictsFromStatus(run.state, run.openQuestion === true, run.status)} /> : null}
      {task.hold ? (
        <div className="hold">
          Held ({task.hold.kind}): {task.hold.message}
        </div>
      ) : null}
    </li>
  );
}
