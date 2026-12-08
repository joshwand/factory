import { useEffect, useRef, useState } from "react";
import { ApiError, postRunAction, type ResumeBody, type RunAction } from "../lib/api.js";
import type { RunResponse } from "../lib/types.js";

export const BLOCKED_STATE = "blocked";
export const ABORT_LABEL = "Abort";
export const RETRY_LABEL = "Retry";
export const RESUME_LABEL = "Resume";
export const RESUME_LIMITS_LABEL = "Higher limits for the resumed step (optional)";
export const TURNS_LABEL = "Turns";
export const MINUTES_LABEL = "Minutes";
export const BUDGET_LABEL = "Add to run budget (USD)";
export const INVALID_TURNS_MESSAGE = "Turns must be a whole number above 0.";
export const INVALID_MINUTES_MESSAGE = "Minutes must be a number above 0.";
export const INVALID_BUDGET_MESSAGE = "The budget to add must be a number above 0.";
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

export type PostRunAction = (runId: number, action: RunAction, body?: ResumeBody) => Promise<RunResponse & { newRunId?: number }>;

const postWithBody: PostRunAction = (runId, action, body) => postRunAction(runId, action, fetch, body);

/** The limits typed into the resume form: empty fields are left out; returns the first problem's message when a field is invalid. */
export function parseResumeLimits(fields: { turns: string; minutes: string; budget: string }): ResumeBody | string {
  const body: ResumeBody = {};
  const turns = fields.turns.trim();
  const minutes = fields.minutes.trim();
  const budget = fields.budget.trim();
  if (turns !== "") {
    if (!/^[1-9]\d*$/.test(turns)) return INVALID_TURNS_MESSAGE;
    body.turns = Number(turns);
  }
  if (minutes !== "") {
    if (!/^\d+(\.\d+)?$/.test(minutes) || Number(minutes) <= 0) return INVALID_MINUTES_MESSAGE;
    body.minutes = Number(minutes);
  }
  if (budget !== "") {
    if (!/^\d+(\.\d+)?$/.test(budget) || Number(budget) <= 0) return INVALID_BUDGET_MESSAGE;
    body.budgetUsd = Number(budget);
  }
  return body;
}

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
 * The block reason and the Abort, Retry and Resume buttons for a blocked run. Both buttons are disabled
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
  const post = props.post ?? postWithBody;
  const [working, setWorking] = useState<RunAction | null>(null);
  const [limits, setLimits] = useState({ turns: "", minutes: "", budget: "" });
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
    let body: ResumeBody | undefined;
    if (action === "resume") {
      const parsed = parseResumeLimits(limits);
      if (typeof parsed === "string") {
        setError(parsed);
        return;
      }
      body = parsed;
    }
    setWorking(action);
    setError(null);
    try {
      const response = body === undefined ? await post(props.runId, action) : await post(props.runId, action, body);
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
        </button>{" "}
        <button type="button" disabled={working !== null} onClick={() => void run("resume")} aria-describedby={error ? errorId : undefined}>
          {working === "resume" ? WORKING_LABEL : RESUME_LABEL}
        </button>
      </div>
      <details className="resume-limits">
        <summary>{RESUME_LIMITS_LABEL}</summary>
        {(
          [
            ["turns", TURNS_LABEL, "1"],
            ["minutes", MINUTES_LABEL, "any"],
            ["budget", BUDGET_LABEL, "any"],
          ] as const
        ).map(([field, label, step]) => (
          <label key={field} className="resume-limit">
            {label}{" "}
            <input
              type="number"
              min="0"
              step={step}
              inputMode="decimal"
              value={limits[field]}
              disabled={working !== null}
              onChange={(e) => setLimits({ ...limits, [field]: e.target.value })}
            />
          </label>
        ))}
      </details>
      {error ? (
        <p className="error" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
