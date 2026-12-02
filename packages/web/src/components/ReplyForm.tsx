import { useEffect, useRef, useState, type KeyboardEvent } from "react";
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
export const REPLY_TOO_LONG_MESSAGE = "Reply is too long; shorten it and try again.";
const HTTP_UNAUTHORIZED = 401;
/** Largest request body the server accepts for a reply; mirrors MAX_REPLY_BODY_BYTES in packages/daemon/src/http/api-routes.ts. */
export const MAX_REPLY_BODY_BYTES = 64 * 1024;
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
    case "payload-too-large":
      return REPLY_TOO_LONG_MESSAGE;
    default:
      return error.status === STATUS_UNREACHABLE && error.code === undefined ? REPLY_UNREACHABLE_MESSAGE : error.message;
  }
}

const textEncoder = new TextEncoder();

/** The size in bytes of the JSON request body that sends `text` as a reply. */
export function replyBodyBytes(text: string): number {
  return textEncoder.encode(JSON.stringify({ text })).length;
}

/**
 * A reply box for a run waiting on the operator. One reply answers every open question of the
 * asked step. Sending is disabled while the text is blank or a send is in flight; Ctrl+Enter or
 * Cmd+Enter sends (a held key does not repeat the send). A reply whose request body would exceed
 * the server limit disables Send and shows a too-long message. A failed send keeps the text,
 * shows a message for the error code, marks the box invalid and moves focus back to it.
 * `onReplied` is called whenever the server accepts the reply, even if the form has unmounted
 * meanwhile (a live update can end the wait before the request resolves); an unmounted form
 * skips only its own state updates. `onSending` reports the start and the end of every send, also
 * after the form has unmounted (on success it fires after `onReplied`). The caller decides whether the reply is still relevant.
 */
export function ReplyForm(props: { runId: number; post?: PostReply; onReplied?: (run: RunResponse) => void; onSending?: (sending: boolean) => void }) {
  const post = props.post ?? postReply;
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const tooLong = replyBodyBytes(text) > MAX_REPLY_BODY_BYTES;
  const canSend = text.trim() !== "" && !sending && !tooLong;
  const shownError = tooLong ? REPLY_TOO_LONG_MESSAGE : error;
  const errorId = `reply-error-${props.runId}`;

  const send = async (): Promise<void> => {
    if (!canSend) return;
    setSending(true);
    setError(null);
    props.onSending?.(true);
    try {
      const updated = await post(props.runId, text);
      if (mounted.current) setText("");
      props.onReplied?.(updated);
    } catch (caught) {
      if (!mounted.current) return;
      setError(replyErrorMessage(caught));
      textareaRef.current?.focus();
    } finally {
      props.onSending?.(false);
      if (mounted.current) setSending(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === SEND_SHORTCUT_KEY && !event.repeat && (event.metaKey || event.ctrlKey)) {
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
        ref={textareaRef}
        id={`reply-text-${props.runId}`}
        aria-invalid={shownError !== null ? true : undefined}
        aria-describedby={shownError !== null ? errorId : undefined}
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
        {shownError !== null ? (
          <span className="error" id={errorId} role="alert">
            {shownError}
          </span>
        ) : null}
      </div>
    </form>
  );
}
