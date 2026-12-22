import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ApiError, postRunAction, type ResolveConflictsBody } from "../lib/api.js";
import {
  RESOLVE_CONFLICTS_BUSY_CODE,
  RESOLVE_CONFLICTS_MERGE_FAILED_CODE,
  RESOLVE_CONFLICTS_NOT_CONFLICTED_CODE,
  RESOLVE_CONFLICTS_OPEN_QUESTION_CODE,
} from "../lib/runs.js";
import type { RunResponse } from "../lib/types.js";
import { CANCEL_LABEL } from "./ApproveActions.js";
import { WORKING_LABEL, actionErrorMessage } from "./BlockedActions.js";
import { MAX_REPLY_BODY_BYTES, replyBodyBytes } from "./ReplyForm.js";

export const RESOLVE_CONFLICTS_LABEL = "Resolve merge conflicts";
export const RESOLVE_CONFLICTS_GUIDANCE_LABEL = "Guidance for combining the two sides (optional)";
export const RESOLVE_CONFLICTS_PLACEHOLDER = "For example: keep both handlers. Press Ctrl+Enter or Cmd+Enter to start.";
export const RESOLVE_CONFLICTS_SUBMIT_LABEL = "Start conflict fix";
export const RESOLVE_CONFLICTS_STARTED_MESSAGE = "Started a merge conflict fix round.";
export const RESOLVE_CONFLICTS_NOT_CONFLICTED_MESSAGE = "The run is no longer waiting on a merge conflict.";
export const RESOLVE_CONFLICTS_OPEN_QUESTION_MESSAGE = "The run has an open question; answer it first.";
export const RESOLVE_CONFLICTS_BUSY_MESSAGE = "A merge conflict fix is already starting for this run.";
export const RESOLVE_CONFLICTS_TOO_LONG_MESSAGE = "The guidance is too long; shorten it and try again.";
const SUBMIT_SHORTCUT_KEY = "Enter";
const PAYLOAD_TOO_LARGE_CODE = "payload-too-large";

export type PostResolveConflicts = (runId: number, body: ResolveConflictsBody) => Promise<RunResponse>;

/** Posts the request through the browser's fetch; an empty body when there is no guidance. */
const postResolveConflicts: PostResolveConflicts = (runId, body) => postRunAction(runId, "resolve-conflicts", fetch, body);

/** The text shown for a refused request; branches on the server's error code, never on message text. */
export function resolveConflictsErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case RESOLVE_CONFLICTS_NOT_CONFLICTED_CODE:
        return RESOLVE_CONFLICTS_NOT_CONFLICTED_MESSAGE;
      case RESOLVE_CONFLICTS_OPEN_QUESTION_CODE:
        return RESOLVE_CONFLICTS_OPEN_QUESTION_MESSAGE;
      case RESOLVE_CONFLICTS_BUSY_CODE:
        return RESOLVE_CONFLICTS_BUSY_MESSAGE;
      case PAYLOAD_TOO_LARGE_CODE:
        return RESOLVE_CONFLICTS_TOO_LONG_MESSAGE;
      case RESOLVE_CONFLICTS_MERGE_FAILED_CODE:
        return error.message;
    }
  }
  return actionErrorMessage(error);
}

/**
 * A Resolve merge conflicts button that opens an optional guidance box. Submitting (blank or not) asks the server to
 * merge the current base into the run branch and start a conflict fix round; Ctrl+Enter or Cmd+Enter submits. The caller
 * decides `visible`. A refusal shows its message and keeps the text; Cancel closes the form without a request. A response
 * for a run the component no longer shows is ignored. `onDone` receives the server's response once it accepts.
 */
export function ResolveConflictsAction(props: { runId: number; visible: boolean; post?: PostResolveConflicts; onDone?: (response: RunResponse) => void }) {
  const post = props.post ?? postResolveConflicts;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<string | null>(null);
  const mounted = useRef(true);
  const shownRun = useRef(props.runId);
  shownRun.current = props.runId;
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    setOpen(false);
    setText("");
    setWorking(false);
    setError(null);
    setOutcome(null);
  }, [props.runId]);
  if (!props.visible && outcome === null) return null;

  const tooLong = replyBodyBytes(text) > MAX_REPLY_BODY_BYTES;
  const submit = async (): Promise<void> => {
    if (working || tooLong) return;
    const runId = props.runId;
    const current = (): boolean => mounted.current && shownRun.current === runId;
    const guidance = text.trim();
    setWorking(true);
    setError(null);
    try {
      const response = await post(runId, guidance ? { text: guidance } : {});
      if (!current()) return;
      setText("");
      setOpen(false);
      setOutcome(RESOLVE_CONFLICTS_STARTED_MESSAGE);
      props.onDone?.(response);
    } catch (err) {
      if (current()) setError(resolveConflictsErrorMessage(err));
    } finally {
      if (current()) setWorking(false);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === SUBMIT_SHORTCUT_KEY && !event.repeat && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void submit();
    }
  };
  const id = `resolve-conflicts-text-${props.runId}`;
  const errorId = `resolve-conflicts-error-${props.runId}`;
  return (
    <div className="resolve-conflicts">
      {props.visible && !open ? (
        <button type="button" onClick={() => setOpen(true)}>
          {RESOLVE_CONFLICTS_LABEL}
        </button>
      ) : null}
      {props.visible && open ? (
        <form
          className="send-back-form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label htmlFor={id}>{RESOLVE_CONFLICTS_GUIDANCE_LABEL}</label>
          <textarea
            id={id}
            className="reply-text"
            rows={4}
            value={text}
            placeholder={RESOLVE_CONFLICTS_PLACEHOLDER}
            readOnly={working}
            aria-invalid={tooLong ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKeyDown}
          />
          {tooLong ? (
            <p className="error" role="alert">
              {RESOLVE_CONFLICTS_TOO_LONG_MESSAGE}
            </p>
          ) : null}
          <button type="submit" disabled={working || tooLong}>
            {working ? WORKING_LABEL : RESOLVE_CONFLICTS_SUBMIT_LABEL}
          </button>{" "}
          <button type="button" disabled={working} onClick={() => setOpen(false)}>
            {CANCEL_LABEL}
          </button>
        </form>
      ) : null}
      {outcome !== null ? (
        <p className="plan-outcome" role="status">
          {outcome}
        </p>
      ) : null}
      {error ? (
        <p className="error" id={errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
