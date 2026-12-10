import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { ApiError, postRunAction, type ResumeBody, type RunAction, type SendBackBody } from "../lib/api.js";
import { SEND_BACK_EMPTY_COMMENT_CODE, SEND_BACK_NOT_SENDABLE_CODE, SEND_BACK_OPEN_QUESTION_CODE, canAbortLive, waitingOn } from "../lib/runs.js";
import type { RunResponse } from "../lib/types.js";
import { CANCEL_LABEL } from "./ApproveActions.js";
import { ABORT_LABEL, WORKING_LABEL, actionErrorMessage } from "./BlockedActions.js";
import { MAX_REPLY_BODY_BYTES, replyBodyBytes } from "./ReplyForm.js";

export const SEND_BACK_LABEL = "Send back";
export const SEND_BACK_COMMENT_LABEL = "What should change?";
export const SEND_BACK_PLACEHOLDER = "Say what to fix or change. Press Ctrl+Enter or Cmd+Enter to send.";
export const SEND_BACK_SUBMIT_LABEL = "Send";
export const CONFIRM_ABORT_LABEL = "Confirm abort";
export const ABORT_PROMPT = "Abort this run? Its agent session stops and the run ends.";
export const SENT_BACK_MESSAGE = "Sent back. The run starts another round.";
export const PLAN_SENT_BACK_MESSAGE = "Sent back. The plan is being revised.";
export const ABORTED_MESSAGE = "Run aborted.";
export const SEND_BACK_NOT_SENDABLE_MESSAGE = "The run is no longer waiting for review or plan approval.";
export const SEND_BACK_OPEN_QUESTION_MESSAGE = "The run has an open question; answer it instead of sending it back.";
export const SEND_BACK_EMPTY_MESSAGE = "Write a comment to send the run back.";
export const SEND_BACK_TOO_LONG_MESSAGE = "The comment is too long; shorten it and try again.";
const SEND_SHORTCUT_KEY = "Enter";
const PAYLOAD_TOO_LARGE_CODE = "payload-too-large";
/** The code the engine gives a refused abort (core ABORT_ERROR_CODE.notBlocked): the run is not in a state that can be aborted. */
const ABORT_REFUSED_CODE = "not-blocked";
export const ABORT_REFUSED_MESSAGE = "The run can no longer be aborted; it may have finished or started merging.";

export type PostReviewAction = (runId: number, action: RunAction, body?: ResumeBody | SendBackBody) => Promise<RunResponse>;

/** Posts a run action through the browser's fetch, with an optional JSON body. */
export const postWithBody: PostReviewAction = (runId, action, body) => postRunAction(runId, action, fetch, body);

/** The text shown for a failed send back or live abort; branches on the server's error code, never on message text. */
export function reviewActionErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case SEND_BACK_NOT_SENDABLE_CODE:
        return SEND_BACK_NOT_SENDABLE_MESSAGE;
      case SEND_BACK_OPEN_QUESTION_CODE:
        return SEND_BACK_OPEN_QUESTION_MESSAGE;
      case SEND_BACK_EMPTY_COMMENT_CODE:
        return SEND_BACK_EMPTY_MESSAGE;
      case PAYLOAD_TOO_LARGE_CODE:
        return SEND_BACK_TOO_LONG_MESSAGE;
      case ABORT_REFUSED_CODE:
        return ABORT_REFUSED_MESSAGE;
    }
  }
  return actionErrorMessage(error);
}

/**
 * A Send back button that opens a comment box. Send is disabled while the comment is blank, over the server's
 * body limit, or `disabled` is set; Ctrl+Enter or Cmd+Enter sends. `onSend` resolves true when the server accepted
 * the comment (the box then closes) and false when it refused (the text is kept).
 */
export function SendBackBox(props: { runId: number; disabled: boolean; working: boolean; onSend: (text: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const tooLong = replyBodyBytes(text) > MAX_REPLY_BODY_BYTES;
  const canSend = text.trim() !== "" && !tooLong && !props.disabled;
  const send = async (): Promise<void> => {
    if (!canSend) return;
    if (await props.onSend(text)) {
      setText("");
      setOpen(false);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === SEND_SHORTCUT_KEY && !event.repeat && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void send();
    }
  };
  if (!open) {
    return (
      <button type="button" disabled={props.disabled} onClick={() => setOpen(true)}>
        {SEND_BACK_LABEL}
      </button>
    );
  }
  const id = `send-back-text-${props.runId}`;
  return (
    <form
      className="send-back-form"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <label htmlFor={id}>{SEND_BACK_COMMENT_LABEL}</label>
      <textarea
        id={id}
        className="reply-text"
        rows={4}
        value={text}
        placeholder={SEND_BACK_PLACEHOLDER}
        readOnly={props.working}
        aria-invalid={tooLong ? true : undefined}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
      {tooLong ? (
        <p className="error" role="alert">
          {SEND_BACK_TOO_LONG_MESSAGE}
        </p>
      ) : null}
      <button type="submit" disabled={!canSend}>
        {props.working ? WORKING_LABEL : SEND_BACK_SUBMIT_LABEL}
      </button>{" "}
      <button type="button" disabled={props.working} onClick={() => setOpen(false)}>
        {CANCEL_LABEL}
      </button>
    </form>
  );
}

/**
 * Send back (with a comment box) for a run that waits on review, and Abort (with a confirmation) for a run with
 * live work or waiting for review. All buttons are disabled while a request is in flight. A refused request shows
 * its message and keeps the comment. A response that arrives after the page switched to another run is ignored.
 * `onDone` receives the server's response once it accepts. Renders nothing for other runs, unless an outcome is on show.
 */
export function ReviewActions(props: {
  runId: number;
  state: string;
  openQuestion?: boolean;
  post?: PostReviewAction;
  onDone?: (action: RunAction, response: RunResponse) => void;
}) {
  const post = props.post ?? postWithBody;
  const [confirming, setConfirming] = useState(false);
  const [working, setWorking] = useState<RunAction | null>(null);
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
  const canSendBack = waitingOn(props) === "review";
  const canAbort = canAbortLive(props);
  useEffect(() => {
    setConfirming(false);
    setError(null);
    setOutcome(null);
    setWorking(null);
  }, [props.runId]);
  useEffect(() => {
    if (!canAbort) setConfirming(false);
  }, [canAbort]);
  if (!canSendBack && !canAbort && outcome === null) return null;

  const run = async (action: RunAction, body?: SendBackBody): Promise<boolean> => {
    if (working !== null) return false;
    const runId = props.runId;
    const current = (): boolean => mounted.current && shownRun.current === runId;
    setWorking(action);
    setError(null);
    try {
      const response = body === undefined ? await post(runId, action) : await post(runId, action, body);
      if (!current()) return true;
      setConfirming(false);
      setOutcome(action === "abort" ? ABORTED_MESSAGE : SENT_BACK_MESSAGE);
      props.onDone?.(action, response);
      return true;
    } catch (err) {
      if (current()) setError(reviewActionErrorMessage(err));
      return false;
    } finally {
      if (current()) setWorking(null);
    }
  };
  const errorId = `review-error-${props.runId}`;
  const busy = working !== null;
  return (
    <div className="review-actions" role="group" aria-label="Review actions">
      {canSendBack ? (
        <>
          <SendBackBox runId={props.runId} disabled={busy} working={working === "send-back"} onSend={(text) => run("send-back", { text })} />{" "}
        </>
      ) : null}
      {canAbort ? (
        confirming ? (
          <>
            <p className="approve-prompt">{ABORT_PROMPT}</p>
            <button type="button" disabled={busy} onClick={() => void run("abort")} aria-describedby={error ? errorId : undefined}>
              {working === "abort" ? WORKING_LABEL : CONFIRM_ABORT_LABEL}
            </button>{" "}
            <button type="button" disabled={busy} onClick={() => setConfirming(false)}>
              {CANCEL_LABEL}
            </button>
          </>
        ) : (
          <button type="button" disabled={busy} onClick={() => setConfirming(true)}>
            {ABORT_LABEL}
          </button>
        )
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
