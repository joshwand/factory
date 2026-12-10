// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api.js";
import {
  ABORTED_MESSAGE,
  ABORT_PROMPT,
  ABORT_REFUSED_MESSAGE,
  ReviewActions,
  SENT_BACK_MESSAGE,
  SEND_BACK_EMPTY_MESSAGE,
  SEND_BACK_NOT_SENDABLE_MESSAGE,
  SEND_BACK_OPEN_QUESTION_MESSAGE,
  SEND_BACK_TOO_LONG_MESSAGE,
  type PostReviewAction,
} from "./ReviewActions.js";
import { STOPPING_MESSAGE, SIGN_IN_MESSAGE, UNREACHABLE_MESSAGE, NOT_FOUND_MESSAGE } from "./BlockedActions.js";
import { MAX_REPLY_BODY_BYTES } from "./ReplyForm.js";

const response = { run: { id: 7 }, steps: [], findings: [], decisions: [], questions: [] } as never;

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
const labels = (): Array<string | null> => [...container.querySelectorAll("button")].map((b) => b.textContent);
const button = (label: string): HTMLButtonElement => [...container.querySelectorAll("button")].find((b) => b.textContent === label)!;
const click = async (b: HTMLButtonElement): Promise<void> => {
  await act(async () => {
    b.click();
  });
};
const textarea = (): HTMLTextAreaElement => container.querySelector("textarea")!;
async function type(text: string): Promise<void> {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    setter.call(textarea(), text);
    textarea().dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const alertText = (): string | undefined => container.querySelector("[role=alert]")?.textContent ?? undefined;

describe("ReviewActions visibility", () => {
  it("offers Send back and Abort for a review-ready run", () => {
    mount(<ReviewActions runId={7} state="awaiting-human" />);
    expect(labels()).toEqual(["Send back", "Abort"]);
  });

  it("offers only Abort for a run waiting on a question, so it never sits beside the reply box with Send back", () => {
    mount(<ReviewActions runId={7} state="awaiting-human" openQuestion />);
    expect(labels()).toEqual(["Abort"]);
  });

  it("offers only Abort for runs with live work", () => {
    for (const state of ["queued", "implement", "verify", "review", "fix"]) {
      act(() => root?.unmount());
      container?.remove();
      mount(<ReviewActions runId={7} state={state} />);
      expect(labels(), state).toEqual(["Abort"]);
    }
  });

  it("offers nothing for blocked, plan-waiting, merging and finished runs", () => {
    for (const state of ["blocked", "awaiting-plan", "merging", "done", "aborted"]) {
      act(() => root?.unmount());
      container?.remove();
      mount(<ReviewActions runId={7} state={state} />);
      expect(container.innerHTML, state).toBe("");
    }
  });
});

describe("ReviewActions send back", () => {
  it("opens a comment box, blocks an empty comment, and posts {text} to send-back", async () => {
    const post = vi.fn<PostReviewAction>().mockResolvedValue(response);
    const onDone = vi.fn();
    mount(<ReviewActions runId={7} state="awaiting-human" post={post} onDone={onDone} />);
    await click(button("Send back"));
    expect(button("Send").disabled).toBe(true);
    await type("   ");
    expect(button("Send").disabled).toBe(true);
    await type("Add a test");
    expect(button("Send").disabled).toBe(false);
    await click(button("Send"));
    expect(post).toHaveBeenCalledExactlyOnceWith(7, "send-back", { text: "Add a test" });
    expect(onDone).toHaveBeenCalledWith("send-back", response);
    expect(container.querySelector("[role=status]")!.textContent).toBe(SENT_BACK_MESSAGE);
  });

  it("sends with Ctrl+Enter and with Cmd+Enter", async () => {
    for (const key of [{ ctrlKey: true }, { metaKey: true }]) {
      const post = vi.fn<PostReviewAction>().mockResolvedValue(response);
      mount(<ReviewActions runId={7} state="awaiting-human" post={post} />);
      await click(button("Send back"));
      await type("Fix it");
      await act(async () => {
        textarea().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, ...key }));
      });
      expect(post).toHaveBeenCalledExactlyOnceWith(7, "send-back", { text: "Fix it" });
      act(() => root?.unmount());
      container.remove();
    }
  });

  it("blocks a comment over the server body limit", async () => {
    const post = vi.fn<PostReviewAction>().mockResolvedValue(response);
    mount(<ReviewActions runId={7} state="awaiting-human" post={post} />);
    await click(button("Send back"));
    await type("x".repeat(MAX_REPLY_BODY_BYTES));
    expect(button("Send").disabled).toBe(true);
    expect(alertText()).toBe(SEND_BACK_TOO_LONG_MESSAGE);
    await type("x".repeat(100));
    expect(button("Send").disabled).toBe(false);
  });

  it("keeps the text and shows the message when the server refuses", async () => {
    const post = vi.fn<PostReviewAction>().mockRejectedValue(new ApiError("x", 409, "not-sendable"));
    mount(<ReviewActions runId={7} state="awaiting-human" post={post} />);
    await click(button("Send back"));
    await type("Fix it");
    await click(button("Send"));
    expect(alertText()).toBe(SEND_BACK_NOT_SENDABLE_MESSAGE);
    expect(textarea().value).toBe("Fix it");
    expect(button("Send").disabled).toBe(false);
  });

  it("ignores a second click while the request is in flight", async () => {
    let resolve!: (r: never) => void;
    const post = vi.fn<PostReviewAction>().mockReturnValue(new Promise((r) => (resolve = r as never)));
    mount(<ReviewActions runId={7} state="awaiting-human" post={post} />);
    await click(button("Send back"));
    await type("Fix it");
    await click(button("Send"));
    expect(button("Working...").disabled).toBe(true);
    expect(button("Abort").disabled).toBe(true);
    await click(button("Working..."));
    expect(post).toHaveBeenCalledTimes(1);
    await act(async () => resolve(response));
  });
});

describe("ReviewActions error messages", () => {
  const cases: Array<[ApiError, string]> = [
    [new ApiError("m", 409, "open-question"), SEND_BACK_OPEN_QUESTION_MESSAGE],
    [new ApiError("m", 400, "empty-comment"), SEND_BACK_EMPTY_MESSAGE],
    [new ApiError("m", 413, "payload-too-large"), SEND_BACK_TOO_LONG_MESSAGE],
    [new ApiError("m", 404, "not-found"), NOT_FOUND_MESSAGE],
    [new ApiError("m", 503, "stopping"), STOPPING_MESSAGE],
    [new ApiError("m", 401), SIGN_IN_MESSAGE],
    [new ApiError("m", 0), UNREACHABLE_MESSAGE],
  ];
  it.each(cases)("shows the message for %s", async (error, message) => {
    const post = vi.fn<PostReviewAction>().mockRejectedValue(error);
    mount(<ReviewActions runId={7} state="awaiting-human" post={post} />);
    await click(button("Send back"));
    await type("Fix it");
    await click(button("Send"));
    expect(alertText()).toBe(message);
  });
});

describe("ReviewActions abort", () => {
  it("asks for confirmation; Cancel sends nothing, Confirm abort posts abort and shows the outcome", async () => {
    const post = vi.fn<PostReviewAction>().mockResolvedValue(response);
    const onDone = vi.fn();
    mount(<ReviewActions runId={7} state="implement" post={post} onDone={onDone} />);
    await click(button("Abort"));
    expect(post).not.toHaveBeenCalled();
    expect(container.textContent).toContain(ABORT_PROMPT);
    await click(button("Cancel"));
    expect(labels()).toEqual(["Abort"]);
    await click(button("Abort"));
    await click(button("Confirm abort"));
    expect(post).toHaveBeenCalledExactlyOnceWith(7, "abort");
    expect(onDone).toHaveBeenCalledWith("abort", response);
    expect(container.querySelector("[role=status]")!.textContent).toBe(ABORTED_MESSAGE);
    act(() => root!.render(<ReviewActions runId={7} state="aborted" post={post} />));
    expect(container.textContent).toBe(ABORTED_MESSAGE);
  });

  it("says the run can no longer be aborted when the server refuses", async () => {
    const post = vi.fn<PostReviewAction>().mockRejectedValue(new ApiError("m", 409, "not-blocked"));
    mount(<ReviewActions runId={7} state="implement" post={post} />);
    await click(button("Abort"));
    await click(button("Confirm abort"));
    expect(alertText()).toBe(ABORT_REFUSED_MESSAGE);
    expect(button("Confirm abort").disabled).toBe(false);
  });
});

describe("ReviewActions run switch", () => {
  it("ignores a response that arrives after the page switched to another run", async () => {
    let resolve!: (r: never) => void;
    const post = vi.fn<PostReviewAction>().mockReturnValue(new Promise((r) => (resolve = r as never)));
    const onDone = vi.fn();
    mount(<ReviewActions runId={7} state="implement" post={post} onDone={onDone} />);
    await click(button("Abort"));
    await click(button("Confirm abort"));
    act(() => root!.render(<ReviewActions runId={8} state="implement" post={post} onDone={onDone} />));
    await act(async () => resolve(response));
    expect(onDone).not.toHaveBeenCalled();
    expect(labels()).toEqual(["Abort"]);
    expect(container.textContent).not.toContain(ABORTED_MESSAGE);
    expect(button("Abort").disabled).toBe(false);
  });
});
