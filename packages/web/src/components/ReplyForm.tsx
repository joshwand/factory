import { useState, type KeyboardEvent } from "react";
import { ApiError, postReply } from "../lib/api.js";
import type { RunResponse } from "../lib/types.js";

export const REPLY_LABEL = "Your reply";
export const SEND_LABEL = "Send";
export const SENDING_LABEL = "Sending...";
export const REPLY_PLACEHOLDER = "Type your answer. Press Ctrl+Enter or Cmd+Enter to send.";
export const REPLY_NO_OPEN_QUESTION_MESSAGE = "This question was already answered or is no longer waiting.";
export const REPLY_NOT_WAITING_MESSAGE = "The run is not waiting for a reply.";
export const REPLY_STOPPING_MESSAGE = "factoryd is shutting down; try again after it restarts.";
export const REPLY_SIGN_IN_MESSAGE = "Your session is not signed in. Run `factory open` to sign in again, then send the reply.";
export const REPLY_UNREACHABLE_MESSAGE = "Cannot reach factoryd; check that it is running and try again.";
const HTTP_UNAUTHORIZED = 401;
const STATUS_UNREACHABLE = 0;
const SEND_SHORTCUT_KEY = "Enter";

export type PostReply = (runId: number, text: string) => Promise<RunResponse>;

/** The text shown for a failed send; branches on the server's error code, never on message text. */
export function replyErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return error instanceof Error ? error.message : String(error);
  if (error.status === HTTP_UNAUTHORIZED) return REPLY_SIGN_IN_MESSAGE;
  switch (error.code) {
    case "no-open-question":
      return REPLY_NO_OPEN_QUESTION_MESSAGE;
    case "not-waiting":
      return REPLY_NOT_WAITING_MESSAGE;
    case "stopping":
      return REPLY_STOPPING_MESSAGE;
    default:
      return error.status === STATUS_UNREACHABLE && error.code === undefined ? REPLY_UNREACHABLE_MESSAGE : error.message;
  }
}

/**
 * A reply box for a run waiting on the operator. One reply answers every open question of the
 * asked step. Sending is disabled while the text is blank or a send is in flight; Ctrl+Enter or
 * Cmd+Enter sends. A failed send keeps the text and shows a message for the error code.
 */
export function ReplyForm(props: { runId: number; post?: PostReply; onReplied?: (run: RunResponse) => void }) {
  const post = props.post ?? postReply;
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canSend = text.trim() !== "" && !sending;

  const send = async (): Promise<void> => {
    if (!canSend) return;
    setSending(true);
    setError(null);
    try {
      const updated = await post(props.runId, text);
      setText("");
      props.onReplied?.(updated);
    } catch (caught) {
      setError(replyErrorMessage(caught));
    } finally {
      setSending(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === SEND_SHORTCUT_KEY && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      void send();
    }
  };

  return (
    <form
      className="reply-form"
      onSubmit={(event) => {
        event.preventDefault();
        void send();
      }}
    >
      <label htmlFor={`reply-text-${props.runId}`}>{REPLY_LABEL}</label>
      <textarea
        id={`reply-text-${props.runId}`}
        className="reply-text"
        rows={4}
        value={text}
        placeholder={REPLY_PLACEHOLDER}
        readOnly={sending}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKeyDown}
      />
      <div className="reply-actions">
        <button type="submit" disabled={!canSend}>
          {sending ? SENDING_LABEL : SEND_LABEL}
        </button>
        {error !== null ? (
          <span className="error" role="alert">
            {error}
          </span>
        ) : null}
      </div>
    </form>
  );
}
