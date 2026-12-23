import type { TaskSummary } from "../backlog/schemas.js";
import type { ProjectConfig } from "../config/index.js";
import type { Run, StoredEvent, Store } from "../store/index.js";
import { diffTasks, TASK_EVENT_KINDS, type TaskChange } from "./diff.js";
import {
  decideTrigger,
  describeBranch,
  HOLD_KINDS,
  isTriggerable,
  subtasksToQueue,
  triggerRuleFor,
  WARNING_KINDS,
} from "./trigger.js";

export const RUN_QUEUED_EVENT = "trigger.queued";
export const QUEUED_RUN_STATE = "queued";
export const AWAITING_HUMAN_RUN_STATE = "awaiting-human";
export const AWAITING_PLAN_RUN_STATE = "awaiting-plan";
/** Event kind the engine appends when a run starts planning (engine/constants.ts, RUN_PLAN_STARTED_EVENT). */
const PLAN_STARTED_EVENT_KIND = "run.planStarted";
/** Run states that wait on the operator and are closed when their task moves to done outside factory. */
const CLOSABLE_WAITING_RUN_STATES: readonly string[] = [AWAITING_HUMAN_RUN_STATE, AWAITING_PLAN_RUN_STATE];
export const DONE_RUN_STATE = "done";
/** Event recorded when a run is closed because its task reached the done status outside factory. */
export const RUN_CLOSED_EVENT = "run.closedTaskDone";

/** Hold kinds that mean "entered ready but could not start yet; start when the cause clears". */
const PENDING_HOLD_KINDS: readonly string[] = [HOLD_KINDS.unmetDependencies, HOLD_KINDS.mainOffBase, HOLD_KINDS.subtasksOpen];

export interface MainStatus {
  onBase: boolean;
  currentBranch: string | null;
}

export interface ApplyTaskListInput {
  store: Store;
  projectId: number;
  config: ProjectConfig;
  tasks: readonly TaskSummary[];
  mainStatus: MainStatus;
  factoryVersion: string;
  /**
   * When false, only runs the trigger over current state (no diff, no snapshot or
   * event writes). Used when the base-branch status changes without a task change.
   */
  diff?: boolean;
}

export interface ApplyTaskListResult {
  changes: TaskChange[];
  events: StoredEvent[];
  queuedRuns: Run[];
  /** Open runs in awaiting-plan whose task is in the active status: the operator approved the plan by moving the task by hand. */
  planApprovals: Run[];
  /** Parents that newly entered ready in this change, with the subtasks factory should assign and move to ready. */
  cascades: SubtaskCascade[];
}

export interface SubtaskCascade {
  parentId: string;
  /** Ids of the subtasks to assign the trigger assignee and move to the ready status. */
  taskIds: string[];
  assignee: string;
  readyStatus: string;
  /** Statuses in which a subtask is left alone when it is re-read before the write. */
  leaveAloneStatuses: string[];
  baseBranch: string;
}

/**
 * Applies one full task list: diffs it against the stored snapshot, appends events,
 * updates the snapshot and evaluates the trigger rule, all in one store transaction so
 * a crash cannot record a change without evaluating it (a task that entered ready would
 * otherwise be missed after a restart, since the snapshot would already show it ready).
 */
export function applyTaskList(input: ApplyTaskListInput): ApplyTaskListResult {
  const { store, projectId, config, tasks } = input;
  return store.transaction(() => {
    const previous = input.diff === false ? undefined : store.listTaskSnapshots(projectId);
    const changes = previous ? diffTasks(previous, tasks) : [];
    const events: StoredEvent[] = [];
    for (const change of changes) events.push(appendChangeEvent(store, projectId, change));
    const entered = previous ? enteredTriggerable(config, previous, tasks) : new Set<string>();

    if (previous) {
      for (const change of changes) {
        if (change.kind === "removed") {
          store.deleteTaskSnapshot(projectId, change.taskId);
          store.clearTaskHold(projectId, change.taskId);
        }
      }
      for (const task of tasks) {
        store.upsertTaskSnapshot({
          projectId,
          taskId: task.id,
          status: task.status,
          assignees: task.assignees,
          title: task.title,
          raw: task,
        });
      }
    }

    if (previous) events.push(...closeRunsOfDoneTasks(store, projectId, config, tasks));

    const plans = previous ? planCascades(config, tasks, entered) : new Map<string, SubtaskCascadePlanFor>();
    const queuedRuns = evaluateTrigger(input, entered);
    for (const run of queuedRuns) {
      events.push(store.appendEvent({ projectId, kind: RUN_QUEUED_EVENT, taskId: run.taskId, payload: { runId: run.id } }));
    }
    const rule = triggerRuleFor(config);
    const cascades = [...plans].flatMap(([parentId, plan]) =>
      plan.queue.length === 0
        ? []
        : [{ parentId, taskIds: plan.queue.map((t) => t.id), assignee: rule.assignee, readyStatus: rule.readyStatus, leaveAloneStatuses: [rule.doneStatus, rule.activeStatus, config.statusMap.review], baseBranch: config.baseBranch }],
    );
    return { changes, events, queuedRuns, planApprovals: runsApprovedByHand(store, projectId, config, tasks), cascades };
  });
}

type SubtaskCascadePlanFor = ReturnType<typeof subtasksToQueue>;

/**
 * For each parent that newly entered ready with the trigger assignee, the subtasks to queue.
 * "Newly entered" is relative to the stored snapshot, so a repeat emission or a restart
 * (the snapshot survives) plans nothing for a parent that is already ready.
 */
function planCascades(config: ProjectConfig, tasks: readonly TaskSummary[], entered: ReadonlySet<string>): Map<string, SubtaskCascadePlanFor> {
  const rule = triggerRuleFor(config);
  const plans = new Map<string, SubtaskCascadePlanFor>();
  for (const task of tasks) {
    if (!entered.has(task.id) || task.labels.includes(config.featureBranch.optOutLabel)) continue;
    const plan = subtasksToQueue(rule, config.featureBranch.optOutLabel, config.statusMap.review, task, tasks);
    if (plan.queue.length > 0) plans.set(task.id, plan);
  }
  return plans;
}

/**
 * The open runs whose plan waits for approval (awaiting-plan) while their task is in the active status.
 * Moving a task to the active status by hand counts as approving its plan. The check looks at the
 * current state, so it finds the move whether it came before or after the run reached awaiting-plan.
 * Factory's own claim write cannot match: claim runs after approval, when the run is no longer awaiting-plan.
 */
function runsApprovedByHand(store: Store, projectId: number, config: ProjectConfig, tasks: readonly TaskSummary[]): Run[] {
  const runs: Run[] = [];
  for (const task of tasks) {
    if (task.status !== config.statusMap.active) continue;
    const run = store.getOpenRun(projectId, task.id);
    if (run?.state !== AWAITING_PLAN_RUN_STATE) continue;
    const started = store.listEvents({ projectId, taskId: task.id }).filter((e) => e.kind === PLAN_STARTED_EVENT_KIND && (e.payload as { runId?: number }).runId === run.id);
    // A task that was already active when planning began (a retried run) is not a hand approval.
    if ((started.at(-1)?.payload as { taskActive?: boolean } | undefined)?.taskActive === true) continue;
    runs.push(run);
  }
  return runs;
}

/**
 * Closes the open run of every task in the done status whose run still waits on the operator (for review or for plan approval).
 * The operator can move a task to done outside factory (a merge, a manual edit); without this the
 * run would stay waiting forever. Runs in any other state are mid-flight or blocked and are left alone.
 */
function closeRunsOfDoneTasks(store: Store, projectId: number, config: ProjectConfig, tasks: readonly TaskSummary[]): StoredEvent[] {
  const events: StoredEvent[] = [];
  for (const task of tasks) {
    if (task.status !== config.statusMap.done) continue;
    const run = store.getOpenRun(projectId, task.id);
    if (!run || !CLOSABLE_WAITING_RUN_STATES.includes(run.state)) continue;
    store.updateRun(run.id, { state: DONE_RUN_STATE });
    events.push(
      store.appendEvent({
        projectId,
        taskId: task.id,
        kind: RUN_CLOSED_EVENT,
        payload: { runId: run.id, from: run.state, to: DONE_RUN_STATE, taskStatus: task.status },
      }),
    );
  }
  return events;
}

/**
 * Task ids that are triggerable now (trigger assignee, ready status) and were not in the
 * stored snapshot: this is how "newly enters ready" is defined. A task that is still
 * triggerable in the snapshot has not entered, however long it has sat there.
 */
export function enteredTriggerable(
  config: ProjectConfig,
  previous: readonly { taskId: string; status: string; assignees: readonly string[] }[],
  tasks: readonly TaskSummary[],
): Set<string> {
  const rule = triggerRuleFor(config);
  const wasTriggerable = new Set(previous.filter((t) => isTriggerable(rule, t)).map((t) => t.taskId));
  return new Set(tasks.filter((t) => isTriggerable(rule, t) && !wasTriggerable.has(t.id)).map((t) => t.id));
}

function appendChangeEvent(store: Store, projectId: number, change: TaskChange): StoredEvent {
  const base = { projectId, taskId: change.taskId };
  switch (change.kind) {
    case "created":
      return store.appendEvent({
        ...base,
        kind: TASK_EVENT_KINDS.created,
        payload: { title: change.task.title, status: change.task.status, assignees: change.task.assignees },
      });
    case "removed":
      return store.appendEvent({
        ...base,
        kind: TASK_EVENT_KINDS.removed,
        payload: { title: change.previous.title, status: change.previous.status, assignees: change.previous.assignees },
      });
    case "statusChanged":
      return store.appendEvent({ ...base, kind: TASK_EVENT_KINDS.statusChanged, payload: { from: change.from, to: change.to } });
    case "assigneeChanged":
      return store.appendEvent({ ...base, kind: TASK_EVENT_KINDS.assigneeChanged, payload: { from: change.from, to: change.to } });
  }
}

/**
 * Evaluates the trigger rule for every task in the list: queues runs, and records or
 * clears the per-task hold and the project warning readable by the web app.
 */
function evaluateTrigger(input: ApplyTaskListInput, entered: ReadonlySet<string>): Run[] {
  const { store, projectId, config, tasks, mainStatus } = input;
  const rule = triggerRuleFor(config);
  const statusById = new Map(tasks.map((t) => [t.id, t.status]));
  const holds = new Map(store.listTaskHolds(projectId).map((h) => [h.taskId, h]));

  if (mainStatus.onBase) store.clearProjectWarning(projectId, WARNING_KINDS.mainOffBase);
  else {
    store.setProjectWarning(
      projectId,
      WARNING_KINDS.mainOffBase,
      `Main checkout is on ${describeBranch(mainStatus.currentBranch)}, not base branch "${config.baseBranch}"; no new runs start and backlog writes are held until it is back on base.`,
    );
  }

  const queued: Run[] = [];
  for (const task of tasks) {
    const decision = decideTrigger({
      rule,
      task,
      statusOf: (id) => statusById.get(id),
      openSubtasks: task.labels.includes(config.featureBranch.optOutLabel)
        ? []
        : tasks.filter((t) => t.parentTaskId === task.id && t.status !== rule.doneStatus).map((t) => ({ id: t.id, status: t.status })),
      leftAlone: task.labels.includes(config.featureBranch.optOutLabel)
        ? []
        : subtasksToQueue(rule, config.featureBranch.optOutLabel, config.statusMap.review, task, tasks).skipped,
      hasOpenRun: store.getOpenRun(projectId, task.id) !== undefined,
      hasPriorRun: store.listRunsForTask(projectId, task.id).length > 0,
      entered: entered.has(task.id),
      pendingHold: PENDING_HOLD_KINDS.includes(holds.get(task.id)?.kind ?? ""),
      mainOnBase: mainStatus.onBase,
      mainBranch: mainStatus.currentBranch,
      baseBranch: config.baseBranch,
    });
    if (decision.action === "hold") {
      store.setTaskHold(projectId, task.id, decision.kind, decision.message, decision.details);
      continue;
    }
    store.clearTaskHold(projectId, task.id);
    if (decision.action === "queue") {
      queued.push(store.createRun({ projectId, taskId: task.id, state: QUEUED_RUN_STATE, factoryVersion: input.factoryVersion }));
    }
  }
  return queued;
}
