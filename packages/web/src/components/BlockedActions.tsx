import { useEffect, useRef, useState } from "react";
import { ApiError, postRunAction, type RunAction } from "../lib/api.js";
import type { RunResponse } from "../lib/types.js";

export const BLOCKED_STATE = "blocked";
export const ABORT_LABEL = "Abort";
export const RETRY_LABEL = "Retry";
export const WORKING_LABEL = "Working...";
export const BLOCK_REASON_LABEL = "Blocked because";
export const NO_REASON_MESSAGE = "No reason was recorded.";
export const NOT_BLOCKED_MESSAGE = "The run is no longer blocked.";
export const NOT_FOUND_MESSAGE = "The run no longer exists.";
export const STOPPING_MESSAGE = "factoryd is shutting down; try again after it restarts.";
export const SIGN_IN_MESSAGE = "Your session is not signed in. Run `factory open` to sign in again, then try again.";
export const UNREACHABLE_MESSAGE = "Cannot reach factoryd; check that it is running and try again.";
const HTTP_UNAUTHORIZED = 401;
const STATUS_UNREACHABLE = 0;

export type PostRunAction = (runId: number, action: RunAction) => Promise<RunResponse & { newRunId?: number }>;

/** The text shown for a failed action; branches on the server's error code, never on message text. */
export function actionErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return error instanceof Error ? error.message : String(error);
  if (error.status === HTTP_UNAUTHORIZED) return SIGN_IN_MESSAGE;
  switch (error.code) {
    case "not-blocked":
      return NOT_BLOCKED_MESSAGE;
    case "not-found":
      return NOT_FOUND_MESSAGE;
    case "stopping":
      return STOPPING_MESSAGE;
    default:
      return error.status === STATUS_UNREACHABLE && error.code === undefined ? UNREACHABLE_MESSAGE : error.message;
  }
}

/**
 * The block reason and the Abort and Retry buttons for a blocked run. Both buttons are disabled
 * while either request is in flight. A failed request shows its message and leaves the buttons
 * usable. `onDone` is called when the server accepts the action, with the server's response.
 * Renders nothing for a run in any other state.
 */
export function BlockedActions(props: {
  runId: number;
  state: string;
  reason: string | null;
  post?: PostRunAction;
  onDone?: (action: RunAction, response: RunResponse & { newRunId?: number }) => void;
  /** Hide the reason when the surrounding view already shows it. */
  hideReason?: boolean;
}) {
  const post = props.post ?? postRunAction;
  const [working, setWorking] = useState<RunAction | null>(null);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  if (props.state !== BLOCKED_STATE) return null;

  const run = async (action: RunAction): Promise<void> => {
    if (working !== null) return;
    setWorking(action);
    setError(null);
    try {
      const response = await post(props.runId, action);
      props.onDone?.(action, response);
    } catch (err) {
      if (mounted.current) setError(actionErrorMessage(err));
    } finally {
      if (mounted.current) setWorking(null);
    }
  };
  const errorId = `blocked-error-${props.runId}`;
  return (
    <div className="blocked-actions" role="group" aria-label="Blocked run actions">
      {props.hideReason ? null : (
        <p className="blocked-reason">
          <strong>{BLOCK_REASON_LABEL}:</strong> {props.reason ?? NO_REASON_MESSAGE}
        </p>
      )}
      <div className="blocked-buttons">
        <button type="button" disabled={working !== null} onClick={() => void run("abort")} aria-describedby={error ? errorId : undefined}>
          {working === "abort" ? WORKING_LABEL : ABORT_LABEL}
        </button>{" "}
        <button type="button" disabled={working !== null} onClick={() => void run("retry")} aria-describedby={error ? errorId : undefined}>
          {working === "retry" ? WORKING_LABEL : RETRY_LABEL}
        </button>
      </div>
      {error ? (
        <p className="error" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
