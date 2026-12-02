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
  REPLY_TOO_LONG_MESSAGE,
  MAX_REPLY_BODY_BYTES,
  ReplyForm,
  replyBodyBytes,
  replyErrorMessage,
  SENDING_LABEL,
} from "./ReplyForm.js";
import { QuestionList, replyCommand, REPLY_FALLBACK_LABEL, REPLY_SENDING_MESSAGE, REPLY_SENT_MESSAGE } from "./TaskParts.js";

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

describe("ReplyForm behaviour", () => {
  it("ignores auto-repeated Ctrl+Enter keydowns", async () => {
    const post = vi.fn().mockResolvedValue(updated);
    mount(<ReplyForm runId={7} post={post} />);
    type("one");
    await act(async () => {
      textarea().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, repeat: true, bubbles: true }));
    });
    expect(post).not.toHaveBeenCalled();
  });

  it("disables Send and shows the too-long message when the request body would exceed the server limit", () => {
    mount(<ReplyForm runId={7} post={vi.fn()} />);
    type("x".repeat(MAX_REPLY_BODY_BYTES));
    expect(sendButton().disabled).toBe(true);
    expect(container.querySelector("[role=alert]")?.textContent).toBe(REPLY_TOO_LONG_MESSAGE);
    expect(textarea().getAttribute("aria-invalid")).toBe("true");
    type("x".repeat(100));
    expect(sendButton().disabled).toBe(false);
    expect(container.querySelector("[role=alert]")).toBeNull();
  });

  it("measures the body in UTF-8 bytes of the JSON request", () => {
    expect(replyBodyBytes("ab")).toBe('{"text":"ab"}'.length);
    expect(replyBodyBytes("\u00e9")).toBe('{"text":"'.length + 2 + '"}'.length);
  });

  it("focuses the box and links it to the error after a failed send, and clears that on a new attempt", async () => {
    const post = vi.fn().mockRejectedValueOnce(new ApiError("m", 409, "not-waiting")).mockResolvedValue(updated);
    mount(<ReplyForm runId={7} post={post} />);
    expect(textarea().getAttribute("aria-invalid")).toBeNull();
    type("Use main");
    await click(sendButton());
    const alert = container.querySelector("[role=alert]")!;
    expect(document.activeElement).toBe(textarea());
    expect(textarea().getAttribute("aria-invalid")).toBe("true");
    expect(textarea().getAttribute("aria-describedby")).toBe(alert.id);
    await click(sendButton());
    expect(textarea().getAttribute("aria-invalid")).toBeNull();
    expect(textarea().getAttribute("aria-describedby")).toBeNull();
  });

  it("still reports an accepted reply after the form has unmounted", async () => {
    let finish: (run: RunResponse) => void = () => {};
    const post = vi.fn().mockReturnValue(new Promise<RunResponse>((resolve) => (finish = resolve)));
    const onReplied = vi.fn();
    mount(<ReplyForm runId={7} post={post} onReplied={onReplied} />);
    type("Use main");
    await click(sendButton());
    act(() => root!.unmount());
    root = undefined;
    await act(async () => finish(updated));
    expect(onReplied).toHaveBeenCalledWith(updated);
  });
});

describe("replyErrorMessage", () => {
  it("maps by error code or status", () => {
    expect(replyErrorMessage(new ApiError("m", 409, "no-open-question"))).toBe(REPLY_NO_OPEN_QUESTION_MESSAGE);
    expect(replyErrorMessage(new ApiError("m", 409, "not-waiting"))).toBe(REPLY_NOT_WAITING_MESSAGE);
    expect(replyErrorMessage(new ApiError("m", 503, "stopping"))).toBe(REPLY_STOPPING_MESSAGE);
    expect(replyErrorMessage(new ApiError("m", 401))).toBe(REPLY_SIGN_IN_MESSAGE);
    expect(replyErrorMessage(new ApiError("m", 413, "payload-too-large"))).toBe(REPLY_TOO_LONG_MESSAGE);
  });

  it("falls back to the server's message for any other code, including a 403 bad-origin", () => {
    expect(replyErrorMessage(new ApiError("Origin is not allowed", 403, "bad-origin"))).toBe("Origin is not allowed");
    expect(replyErrorMessage(new ApiError("Something else", 500, "internal"))).toBe("Something else");
  });
});

describe("QuestionList callout accessibility", () => {
  describe("reply progress and follow-up questions", () => {
    const answered: QuestionRecord = { ...open, open: false, reply: "Make it simple.", repliedAt: 2_000_000 };
    const followUp: QuestionRecord = { ...open, id: 2, question: "Simple how?", askedAt: 3_000_000 };

    function startSend() {
      let finish: (run: RunResponse) => void = () => {};
      const post = vi.fn().mockReturnValue(new Promise<RunResponse>((resolve) => (finish = resolve)));
      const list = (state: string, questions: QuestionRecord[]): ReactElement => (
        <QuestionList runId={7} runState={state} questions={questions} post={post} />
      );
      mount(list("awaiting-human", [open]));
      return { list, finish: (run: RunResponse) => act(async () => finish(run)) };
    }

    it("shows a sending status once a live update has removed the form, then the sent status (no gap)", async () => {
      const { list, finish } = startSend();
      type("Make it simple.");
      await click(sendButton());
      expect(container.querySelector("textarea")).not.toBeNull();
      act(() => root!.render(list("implement", [answered])));
      expect(container.querySelector("textarea")).toBeNull();
      expect(container.querySelector(".reply-status")?.textContent).toBe(REPLY_SENDING_MESSAGE);
      await finish(updated);
      expect(container.querySelector(".reply-status")?.textContent).toBe(REPLY_SENT_MESSAGE);
    });

    it("keeps the sent status outside the attention box when a follow-up question arrives", async () => {
      const { list, finish } = startSend();
      type("Make it simple.");
      await click(sendButton());
      act(() => root!.render(list("awaiting-human", [answered, followUp])));
      await finish(updated);
      const status = container.querySelector(".reply-status")!;
      expect(status.textContent).toBe(REPLY_SENT_MESSAGE);
      const box = container.querySelector(".admonition-attention")!;
      expect(box.contains(status)).toBe(false);
      expect(box.textContent).toContain("Simple how?");
      expect(box.textContent).not.toContain(REPLY_SENT_MESSAGE);
      expect(box.textContent).not.toContain("Which branch?");
    });

    it("moves focus to the new question's title when a follow-up arrives after the form lost focus", async () => {
      const { list, finish } = startSend();
      type("Make it simple.");
      textarea().focus();
      await click(sendButton());
      act(() => root!.render(list("implement", [answered])));
      expect(document.activeElement).toBe(document.body);
      await finish(updated);
      expect(document.activeElement).toBe(container.querySelector(".reply-status"));
      act(() => root!.render(list("awaiting-human", [answered, followUp])));
      expect(document.activeElement).toBe(container.querySelector("h3.admonition-title"));
    });

    it("moves focus to the status line when the box disappears after the reply was accepted", async () => {
      const { list, finish } = startSend();
      type("Make it simple.");
      await click(sendButton());
      await finish(updated);
      expect(document.activeElement).toBe(container.querySelector("h3.admonition-title"));
      act(() => root!.render(list("implement", [answered])));
      expect(container.querySelector(".admonition-attention")).toBeNull();
      expect(document.activeElement).toBe(container.querySelector(".reply-status"));
    });

    it("does not take focus from a field the operator is using when a follow-up arrives", () => {
      const { list } = startSend();
      const other = document.createElement("input");
      document.body.appendChild(other);
      other.focus();
      act(() => root!.render(list("awaiting-human", [answered, followUp])));
      expect(document.activeElement).toBe(other);
      other.remove();
    });

    it("shows nothing for a failed send once the form is gone", async () => {
      let fail: (error: unknown) => void = () => {};
      const post = vi.fn().mockReturnValue(new Promise<RunResponse>((_resolve, reject) => (fail = reject)));
      mount(<QuestionList runId={7} runState="awaiting-human" questions={[open]} post={post} />);
      type("Make it simple.");
      await click(sendButton());
      act(() => root!.render(<QuestionList runId={7} runState="implement" questions={[answered]} post={post} />));
      await act(async () => fail(new Error("boom")));
      expect(container.querySelector(".reply-status")).toBeNull();
    });

    it("renders the confirmation as a polite status line", async () => {
      const { finish } = startSend();
      type("Make it simple.");
      await click(sendButton());
      await finish(updated);
      const status = container.querySelector("[role=status]")!;
      expect(status.className).toBe("reply-status");
      expect(status.getAttribute("aria-live")).toBe("polite");
    });
  });

  it("titles the callout with a heading that labels the region", () => {
    mount(<QuestionList runId={7} runState="awaiting-human" questions={[open]} />);
    const region = container.querySelector("[role=region]")!;
    const title = region.querySelector("h3.admonition-title")!;
    expect(title.id).not.toBe("");
    expect(region.getAttribute("aria-labelledby")).toBe(title.id);
    expect(title.getAttribute("tabindex")).toBe("-1");
    expect(container.querySelector("[role=status][aria-live=polite]")?.textContent).toBe("");
  });

  it("announces Reply sent. and moves focus to the title after a successful send", async () => {
    const post = vi.fn().mockResolvedValue(updated);
    const onReplied = vi.fn();
    mount(<QuestionList runId={7} runState="awaiting-human" questions={[open]} post={post} onReplied={onReplied} />);
    type("Use main");
    await click(sendButton());
    expect(container.querySelector("[role=status]")?.textContent).toBe(REPLY_SENT_MESSAGE);
    expect(document.activeElement).toBe(container.querySelector(".admonition-title"));
    expect(onReplied).toHaveBeenCalledWith(updated);
  });

  it("announces Reply sent. and focuses the status when a live update unmounts the form before the send resolves", async () => {
    let finish: (run: RunResponse) => void = () => {};
    const post = vi.fn().mockReturnValue(new Promise<RunResponse>((resolve) => (finish = resolve)));
    const onReplied = vi.fn();
    const list = (runState: string, question: QuestionRecord): ReactElement => (
      <QuestionList runId={7} runState={runState} questions={[question]} post={post} onReplied={onReplied} />
    );
    mount(list("awaiting-human", open));
    type("Use main");
    textarea().focus();
    await click(sendButton());
    act(() => root!.render(list("implement", { ...open, open: false, reply: "Use main", repliedAt: 2_000_000 })));
    expect(container.querySelector("textarea")).toBeNull();
    expect(document.activeElement).toBe(document.body);
    await act(async () => finish(updated));
    expect(container.querySelector("[role=status]")?.textContent).toBe(REPLY_SENT_MESSAGE);
    expect(document.activeElement).toBe(container.querySelector("[role=status]"));
    expect(onReplied).toHaveBeenCalledWith(updated);
  });

  it("ignores a reply that resolves after the question list has unmounted", async () => {
    let finish: (run: RunResponse) => void = () => {};
    const post = vi.fn().mockReturnValue(new Promise<RunResponse>((resolve) => (finish = resolve)));
    const onReplied = vi.fn();
    mount(<QuestionList runId={7} runState="awaiting-human" questions={[open]} post={post} onReplied={onReplied} />);
    type("Use main");
    await click(sendButton());
    act(() => root!.unmount());
    root = undefined;
    await act(async () => finish(updated));
    expect(onReplied).not.toHaveBeenCalled();
  });

  it("copies exactly the reply command", () => {
    const onCopy = vi.fn();
    mount(<QuestionList runId={7} runState="awaiting-human" questions={[open]} onCopy={onCopy} />);
    act(() => container.querySelector<HTMLButtonElement>("button.copy-path")!.click());
    expect(onCopy).toHaveBeenCalledWith(replyCommand(7));
    expect(replyCommand(7)).toBe("factory reply 7 -");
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

  it("shows an open question in the attention callout and leaves an answered question out of it", () => {
    const answered = { ...open, open: false, reply: "Use main", repliedAt: 2_000_000 };
    const attention = renderToString(<QuestionList runId={7} runState="awaiting-human" questions={[open]} />);
    const none = renderToString(<QuestionList runId={7} runState="running" questions={[answered]} />);
    expect(attention).toContain("admonition admonition-attention");
    expect(none).toBe("");
  });

  it("titles the callout with a heading that labels the region", () => {
    mount(<QuestionList runId={7} runState="awaiting-human" questions={[open]} />);
    const region = container.querySelector("[role=region]")!;
    const title = region.querySelector("h3.admonition-title")!;
    expect(title.id).not.toBe("");
    expect(region.getAttribute("aria-labelledby")).toBe(title.id);
    expect(title.getAttribute("tabindex")).toBe("-1");
    expect(container.querySelector("[role=status][aria-live=polite]")?.textContent).toBe("");
  });

  it("announces Reply sent. and moves focus to the title after a successful send", async () => {
    const post = vi.fn().mockResolvedValue(updated);
    const onReplied = vi.fn();
    mount(<QuestionList runId={7} runState="awaiting-human" questions={[open]} post={post} onReplied={onReplied} />);
    type("Use main");
    await click(sendButton());
    expect(container.querySelector("[role=status]")?.textContent).toBe(REPLY_SENT_MESSAGE);
    expect(document.activeElement).toBe(container.querySelector(".admonition-title"));
    expect(onReplied).toHaveBeenCalledWith(updated);
  });

  it("announces Reply sent. and focuses the status when a live update unmounts the form before the send resolves", async () => {
    let finish: (run: RunResponse) => void = () => {};
    const post = vi.fn().mockReturnValue(new Promise<RunResponse>((resolve) => (finish = resolve)));
    const onReplied = vi.fn();
    const list = (runState: string, question: QuestionRecord): ReactElement => (
      <QuestionList runId={7} runState={runState} questions={[question]} post={post} onReplied={onReplied} />
    );
    mount(list("awaiting-human", open));
    type("Use main");
    textarea().focus();
    await click(sendButton());
    act(() => root!.render(list("implement", { ...open, open: false, reply: "Use main", repliedAt: 2_000_000 })));
    expect(container.querySelector("textarea")).toBeNull();
    expect(document.activeElement).toBe(document.body);
    await act(async () => finish(updated));
    expect(container.querySelector("[role=status]")?.textContent).toBe(REPLY_SENT_MESSAGE);
    expect(document.activeElement).toBe(container.querySelector("[role=status]"));
    expect(onReplied).toHaveBeenCalledWith(updated);
  });

  it("ignores a reply that resolves after the question list has unmounted", async () => {
    let finish: (run: RunResponse) => void = () => {};
    const post = vi.fn().mockReturnValue(new Promise<RunResponse>((resolve) => (finish = resolve)));
    const onReplied = vi.fn();
    mount(<QuestionList runId={7} runState="awaiting-human" questions={[open]} post={post} onReplied={onReplied} />);
    type("Use main");
    await click(sendButton());
    act(() => root!.unmount());
    root = undefined;
    await act(async () => finish(updated));
    expect(onReplied).not.toHaveBeenCalled();
  });

  it("copies exactly the reply command", () => {
    const onCopy = vi.fn();
    mount(<QuestionList runId={7} runState="awaiting-human" questions={[open]} onCopy={onCopy} />);
    act(() => container.querySelector<HTMLButtonElement>("button.copy-path")!.click());
    expect(onCopy).toHaveBeenCalledWith(replyCommand(7));
    expect(replyCommand(7)).toBe("factory reply 7 -");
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

  it("titles the callout by question count", () => {
    const two = [open, { ...open, id: 2 }];
    expect(renderToString(<QuestionList runId={7} runState="awaiting-human" questions={[open]} />)).toContain("Question from the agent<");
    expect(renderToString(<QuestionList runId={7} runState="awaiting-human" questions={two} />)).toContain("Questions from the agent<");
  });
});
