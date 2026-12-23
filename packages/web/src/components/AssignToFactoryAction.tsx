import { useEffect, useRef, useState } from "react";
import { ApiError, type AssignToFactoryResponse, postAssignToFactory } from "../lib/api.js";
import { canAssignToFactory } from "../lib/assignee.js";
import { WORKING_LABEL, actionErrorMessage } from "./BlockedActions.js";

export const ASSIGN_TO_FACTORY_LABEL = "Assign to factory";
export const ASSIGN_ASSIGNED_MESSAGE = "Assigned to factory.";
export const ASSIGN_DONE_MESSAGE = "This task is done, so it cannot be assigned to factory.";
export const ASSIGN_ALREADY_MESSAGE = "This task is already assigned to factory.";
export const ASSIGN_OPEN_RUN_MESSAGE = "This task already has an open run.";
const ASSIGN_CODE_DONE = "task-done";
const ASSIGN_CODE_ALREADY = "already-assigned";
const ASSIGN_CODE_OPEN_RUN = "open-run";
const ASSIGN_CODE_NOT_READY = "assigned-not-ready";

export type PostAssignToFactory = (project: string, taskId: string) => Promise<AssignToFactoryResponse>;

const defaultPost: PostAssignToFactory = (project, taskId) => postAssignToFactory(project, taskId, fetch);

/** What the page shows after the server accepted: queued text when the writes are held, otherwise the plain success text. */
export function assignOutcomeMessage(response: AssignToFactoryResponse): string {
  return response.held
    ? `Queued until main is back on ${response.branch ?? "its base branch"}; the task is assigned then.`
    : ASSIGN_ASSIGNED_MESSAGE;
}

/** The text shown for a refused request; branches on the server's error code, never on message text. */
export function assignErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case ASSIGN_CODE_DONE:
        return ASSIGN_DONE_MESSAGE;
      case ASSIGN_CODE_ALREADY:
        return ASSIGN_ALREADY_MESSAGE;
      case ASSIGN_CODE_OPEN_RUN:
        return ASSIGN_OPEN_RUN_MESSAGE;
      case ASSIGN_CODE_NOT_READY:
        return error.message;
    }
  }
  return actionErrorMessage(error);
}

/**
 * An Assign to factory button for a task that is not done, not assigned to factory and has no open run. One click asks the
 * server to add the project's trigger assignee and move the task to the ready status. While the request runs the button is
 * disabled, so a second click is ignored. After the server accepts, the button gives way to a status line (queued text when
 * main is off its base branch); a failure shows its error and leaves the button usable. `onDone` receives the response.
 */
export function AssignToFactoryAction(props: {
  project: string;
  taskId: string;
  status: string;
  assignees: readonly string[] | undefined;
  doneStatus: string | null | undefined;
  hasOpenRun: boolean;
  triggerAssignee?: string | null;
  /** Changes whenever the task changes (its updatedAt); a status line from an earlier click is dropped once it differs. */
  taskVersion?: number;
  post?: PostAssignToFactory;
  onDone?: (response: AssignToFactoryResponse) => void;
}) {
  const post = props.post ?? defaultPost;
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shownOutcome, setOutcome] = useState<{ text: string; version: number | undefined } | null>(null);
  const outcome = shownOutcome !== null && shownOutcome.version === props.taskVersion ? shownOutcome.text : null;
  const mounted = useRef(true);
  const shownTask = useRef(`${props.project}/${props.taskId}`);
  shownTask.current = `${props.project}/${props.taskId}`;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    setWorking(false);
    setError(null);
    setOutcome(null);
  }, [props.project, props.taskId]);
  const eligible = canAssignToFactory(props);
  if (!eligible && outcome === null) return null;

  const submit = async (): Promise<void> => {
    if (working) return;
    const key = shownTask.current;
    const current = (): boolean => mounted.current && shownTask.current === key;
    setWorking(true);
    setError(null);
    try {
      const response = await post(props.project, props.taskId);
      if (!current()) return;
      setOutcome({ text: assignOutcomeMessage(response), version: props.taskVersion });
      props.onDone?.(response);
    } catch (err) {
      if (current()) setError(assignErrorMessage(err));
    } finally {
      if (current()) setWorking(false);
    }
  };
  const errorId = `assign-factory-error-${props.taskId}`;
  return (
    <div className="assign-factory">
      {outcome === null ? (
        <button type="button" className="assign-factory-button" disabled={working} aria-describedby={error ? errorId : undefined} onClick={() => void submit()}>
          {working ? WORKING_LABEL : ASSIGN_TO_FACTORY_LABEL}
        </button>
      ) : (
        <p className="plan-outcome" role="status">
          {outcome}
        </p>
      )}
      {error ? (
        <p className="error" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
