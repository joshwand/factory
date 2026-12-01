// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api.js";
import type { QuestionRecord, RunResponse } from "../lib/types.js";
import {
  REPLY_NO_OPEN_QUESTION_MESSAGE,
  REPLY_NOT_WAITING_MESSAGE,
  REPLY_SIGN_IN_MESSAGE,
  REPLY_STOPPING_MESSAGE,
  ReplyForm,
  replyErrorMessage,
  SENDING_LABEL,
} from "./ReplyForm.js";
import { QuestionList, replyCommand, REPLY_FALLBACK_LABEL } from "./TaskParts.js";

const open: QuestionRecord = { id: 1, stepId: 4, question: "Which branch?", askedAt: 1_000_000, reply: null, repliedAt: null, open: true };
const updated = { run: { id: 7 }, steps: [], findings: [], decisions: [], questions: [] } as unknown as RunResponse;

let root: Root | undefined;
let container: HTMLElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  container?.remove();
});

function mount(element: ReactElement): void {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(element));
}

const textarea = (): HTMLTextAreaElement => container.querySelector("textarea")!;
const sendButton = (): HTMLButtonElement => container.querySelector("button[type=submit]")!;

function type(text: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => {
    setter.call(textarea(), text);
    textarea().dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function click(button: HTMLButtonElement): Promise<void> {
  await act(async () => {
    button.click();
  });
}

describe("ReplyForm", () => {
  it("has a labelled multi-line box and a Send button disabled while the text is empty or blank", () => {
    mount(<ReplyForm runId={7} post={vi.fn()} />);
    expect(container.querySelector("label")?.textContent).toBe("Your reply");
    expect(container.querySelector("label")?.getAttribute("for")).toBe(textarea().id);
    expect(sendButton().textContent).toBe("Send");
    expect(sendButton().disabled).toBe(true);
    type("   \n ");
    expect(sendButton().disabled).toBe(true);
    type("Use main");
    expect(sendButton().disabled).toBe(false);
  });

  it("sends the run id and text, then clears the box and reports the updated run", async () => {
    const post = vi.fn().mockResolvedValue(updated);
    const onReplied = vi.fn();
    mount(<ReplyForm runId={7} post={post} onReplied={onReplied} />);
    type("Use main");
    await click(sendButton());
    expect(post).toHaveBeenCalledWith(7, "Use main");
    expect(onReplied).toHaveBeenCalledWith(updated);
    expect(textarea().value).toBe("");
  });

  it("shows Sending... and disables Send while the request is in flight", async () => {
    let finish: (run: RunResponse) => void = () => {};
    const post = vi.fn().mockReturnValue(new Promise<RunResponse>((resolve) => (finish = resolve)));
    mount(<ReplyForm runId={7} post={post} />);
    type("Use main");
    await click(sendButton());
    expect(sendButton().textContent).toBe(SENDING_LABEL);
    expect(sendButton().disabled).toBe(true);
    await act(async () => finish(updated));
    expect(sendButton().textContent).toBe("Send");
  });

  it("sends on Ctrl+Enter and on Cmd+Enter but not on plain Enter", async () => {
    const post = vi.fn().mockResolvedValue(updated);
    mount(<ReplyForm runId={7} post={post} />);
    const press = async (init: KeyboardEventInit): Promise<void> => {
      await act(async () => {
        textarea().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, ...init }));
      });
    };
    type("one");
    await press({});
    expect(post).not.toHaveBeenCalled();
    await press({ ctrlKey: true });
    expect(post).toHaveBeenCalledTimes(1);
    type("two");
    await press({ metaKey: true });
    expect(post).toHaveBeenLastCalledWith(7, "two");
  });

  it("keeps the text and shows the mapped message when the send fails", async () => {
    const post = vi.fn().mockRejectedValue(new ApiError("server words", 409, "no-open-question"));
    const onReplied = vi.fn();
    mount(<ReplyForm runId={7} post={post} onReplied={onReplied} />);
    type("Use main");
    await click(sendButton());
    expect(textarea().value).toBe("Use main");
    expect(container.querySelector("[role=alert]")?.textContent).toBe(REPLY_NO_OPEN_QUESTION_MESSAGE);
    expect(onReplied).not.toHaveBeenCalled();
    expect(sendButton().disabled).toBe(false);
  });
});

describe("replyErrorMessage", () => {
  it("maps by error code or status", () => {
    expect(replyErrorMessage(new ApiError("m", 409, "no-open-question"))).toBe(REPLY_NO_OPEN_QUESTION_MESSAGE);
    expect(replyErrorMessage(new ApiError("m", 409, "not-waiting"))).toBe(REPLY_NOT_WAITING_MESSAGE);
    expect(replyErrorMessage(new ApiError("m", 503, "stopping"))).toBe(REPLY_STOPPING_MESSAGE);
    expect(replyErrorMessage(new ApiError("m", 401))).toBe(REPLY_SIGN_IN_MESSAGE);
  });

  it("falls back to the server's message for any other code", () => {
    expect(replyErrorMessage(new ApiError("Reply is too large.", 413, "payload-too-large"))).toBe("Reply is too large.");
  });
});

describe("QuestionList reply form", () => {
  it("renders the form and the terminal fallback only for an open question of an awaiting-human run", () => {
    const html = renderToString(<QuestionList runId={7} runState="awaiting-human" questions={[open]} />);
    expect(html).toContain("Your reply");
    expect(html).toContain(REPLY_FALLBACK_LABEL);
    expect(html).toContain(replyCommand(7));
    expect(html).toContain("Copy</button>");
  });

  it("renders no form for an answered question or a run that is not waiting", () => {
    const answered = { ...open, open: false, reply: "Use main", repliedAt: 2_000_000 };
    expect(renderToString(<QuestionList runId={7} runState="running" questions={[answered]} />)).not.toContain("Your reply");
    expect(renderToString(<QuestionList runId={7} runState="blocked" questions={[{ ...open, open: false }]} />)).not.toContain("Your reply");
    expect(renderToString(<QuestionList runId={7} runState="running" questions={[open]} />)).not.toContain("Your reply");
  });

  it("gives an open question and an answered question different callout classes", () => {
    const answered = { ...open, open: false, reply: "Use main", repliedAt: 2_000_000 };
    const attention = renderToString(<QuestionList runId={7} runState="awaiting-human" questions={[open]} />);
    const info = renderToString(<QuestionList runId={7} runState="running" questions={[answered]} />);
    expect(attention).toContain("admonition admonition-attention");
    expect(attention).not.toContain("admonition-info");
    expect(info).toContain("admonition admonition-info");
    expect(info).not.toContain("admonition-attention");
  });

  it("titles the callout by question count", () => {
    const two = [open, { ...open, id: 2 }];
    expect(renderToString(<QuestionList runId={7} runState="awaiting-human" questions={[open]} />)).toContain("Question from the agent<");
    expect(renderToString(<QuestionList runId={7} runState="awaiting-human" questions={two} />)).toContain("Questions from the agent<");
  });
});
