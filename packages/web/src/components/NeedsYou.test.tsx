// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api.js";
import { run, task } from "../lib/fixtures.js";
import { NeedsYou } from "./NeedsYou.js";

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
async function type(text: string): Promise<void> {
  const area = container.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, text);
    area.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
const send = async (): Promise<void> => {
  await act(async () => {
    [...container.querySelectorAll("button")].find((b) => b.textContent === "Send")!.click();
  });
};

const asking = { projectSlug: "alpha", task: task({ taskId: "A-1" }), run: run({ id: 5, state: "awaiting-human", openQuestion: true, openQuestions: [{ id: 1, question: "Which database?" }] }) };
const review = { projectSlug: "alpha", task: task({ taskId: "A-2" }), run: run({ id: 6, state: "awaiting-human", openQuestion: false, openQuestions: [] }) };

describe("NeedsYou inline reply", () => {
  it("shows the question text and a reply box for a run waiting on a question, and none for a review-ready run", () => {
    mount(<NeedsYou items={[asking, review]} />);
    expect(container.querySelector(".question-text")!.textContent).toBe("Which database?");
    expect(container.querySelectorAll("textarea")).toHaveLength(1);
    const chips = [...container.querySelectorAll(".chip-needs-you")].map((c) => c.textContent);
    expect(chips).toEqual(["Question for you", "Ready for review"]);
  });

  it("posts the reply for that run and asks for that project's tasks to be refetched", async () => {
    const post = vi.fn().mockResolvedValue({ run: { id: 5 } });
    const onReplied = vi.fn();
    mount(<NeedsYou items={[asking]} post={post} onReplied={onReplied} />);
    await type("Postgres");
    await send();
    expect(post).toHaveBeenCalledExactlyOnceWith(5, "Postgres");
    expect(onReplied).toHaveBeenCalledExactlyOnceWith("alpha");
  });

  it("keeps the typed text and shows the error when the server refuses", async () => {
    const post = vi.fn().mockRejectedValue(new ApiError("m", 409, "no-open-question"));
    const onReplied = vi.fn();
    mount(<NeedsYou items={[asking]} post={post} onReplied={onReplied} />);
    await type("Postgres");
    await send();
    expect(container.querySelector("textarea")!.value).toBe("Postgres");
    expect(container.querySelector("[role=alert]")!.textContent).toContain("already answered");
    expect(onReplied).not.toHaveBeenCalled();
  });
});
