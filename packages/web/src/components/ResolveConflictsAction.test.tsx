// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api.js";
import { MAX_REPLY_BODY_BYTES } from "./ReplyForm.js";
import {
  RESOLVE_CONFLICTS_BUSY_MESSAGE,
  RESOLVE_CONFLICTS_LABEL,
  RESOLVE_CONFLICTS_NOT_CONFLICTED_MESSAGE,
  RESOLVE_CONFLICTS_OPEN_QUESTION_MESSAGE,
  RESOLVE_CONFLICTS_STARTED_MESSAGE,
  RESOLVE_CONFLICTS_SUBMIT_LABEL,
  RESOLVE_CONFLICTS_TOO_LONG_MESSAGE,
  ResolveConflictsAction,
  type PostResolveConflicts,
} from "./ResolveConflictsAction.js";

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
const button = (label: string): HTMLButtonElement | undefined => [...container.querySelectorAll("button")].find((b) => b.textContent === label);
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

describe("ResolveConflictsAction", () => {
  it("renders nothing when it is not visible", () => {
    mount(<ResolveConflictsAction runId={7} visible={false} />);
    expect(container.innerHTML).toBe("");
  });

  it("opens an optional guidance box from the button and Cancel closes it without a request", async () => {
    const post = vi.fn<PostResolveConflicts>();
    mount(<ResolveConflictsAction runId={7} visible post={post} />);
    await click(button(RESOLVE_CONFLICTS_LABEL)!);
    expect(container.querySelector("textarea")).not.toBeNull();
    await type("draft");
    await click(button("Cancel")!);
    expect(container.querySelector("textarea")).toBeNull();
    expect(button(RESOLVE_CONFLICTS_LABEL)).toBeDefined();
    expect(post).not.toHaveBeenCalled();
  });

  it("submits a blank box as {} and shows the outcome", async () => {
    const post = vi.fn<PostResolveConflicts>().mockResolvedValue(response);
    const onDone = vi.fn();
    mount(<ResolveConflictsAction runId={7} visible post={post} onDone={onDone} />);
    await click(button(RESOLVE_CONFLICTS_LABEL)!);
    expect(button(RESOLVE_CONFLICTS_SUBMIT_LABEL)!.disabled).toBe(false);
    await click(button(RESOLVE_CONFLICTS_SUBMIT_LABEL)!);
    expect(post).toHaveBeenCalledWith(7, {});
    expect(onDone).toHaveBeenCalledWith(response);
    expect(container.textContent).toContain(RESOLVE_CONFLICTS_STARTED_MESSAGE);
    expect(container.querySelector("textarea")).toBeNull();
  });

  it("submits the trimmed guidance as {text}, also with Ctrl+Enter", async () => {
    const post = vi.fn<PostResolveConflicts>().mockResolvedValue(response);
    mount(<ResolveConflictsAction runId={7} visible post={post} />);
    await click(button(RESOLVE_CONFLICTS_LABEL)!);
    await type("  keep both handlers  ");
    await act(async () => {
      textarea().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }));
    });
    expect(post).toHaveBeenCalledWith(7, { text: "keep both handlers" });
  });

  it.each([
    ["not-conflicted", RESOLVE_CONFLICTS_NOT_CONFLICTED_MESSAGE],
    ["open-question", RESOLVE_CONFLICTS_OPEN_QUESTION_MESSAGE],
    ["busy", RESOLVE_CONFLICTS_BUSY_MESSAGE],
    ["payload-too-large", RESOLVE_CONFLICTS_TOO_LONG_MESSAGE],
  ])("keeps the text and shows a message for the %s refusal", async (code, message) => {
    const post = vi.fn<PostResolveConflicts>().mockRejectedValue(new ApiError("server text", 409, code));
    mount(<ResolveConflictsAction runId={7} visible post={post} />);
    await click(button(RESOLVE_CONFLICTS_LABEL)!);
    await type("my guidance");
    await click(button(RESOLVE_CONFLICTS_SUBMIT_LABEL)!);
    expect(alertText()).toBe(message);
    expect(textarea().value).toBe("my guidance");
  });

  it("shows the server's text for a merge-failed refusal", async () => {
    const post = vi.fn<PostResolveConflicts>().mockRejectedValue(new ApiError("git merge failed: local changes", 409, "merge-failed"));
    mount(<ResolveConflictsAction runId={7} visible post={post} />);
    await click(button(RESOLVE_CONFLICTS_LABEL)!);
    await click(button(RESOLVE_CONFLICTS_SUBMIT_LABEL)!);
    expect(alertText()).toBe("git merge failed: local changes");
  });

  it("blocks a guidance text over the body limit", async () => {
    const post = vi.fn<PostResolveConflicts>();
    mount(<ResolveConflictsAction runId={7} visible post={post} />);
    await click(button(RESOLVE_CONFLICTS_LABEL)!);
    await type("x".repeat(MAX_REPLY_BODY_BYTES + 1));
    expect(button(RESOLVE_CONFLICTS_SUBMIT_LABEL)!.disabled).toBe(true);
    expect(alertText()).toBe(RESOLVE_CONFLICTS_TOO_LONG_MESSAGE);
  });
});
