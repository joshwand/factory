// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api.js";
import { run, task } from "../lib/fixtures.js";
import type { MergeOutput } from "../lib/types.js";
import {
  APPROVE_LABEL,
  ApproveAction,
  CANCEL_LABEL,
  CONFIRM_APPROVE_LABEL,
  MERGE_WAITING_MESSAGE,
  MERGING_MESSAGE,
  MergeStatus,
  NOT_AWAITING_MESSAGE,
  OPEN_QUESTION_MESSAGE,
  REFUSAL_REASON_LABELS,
  type PostApprove,
} from "./ApproveActions.js";
import { TaskCard } from "./TaskCard.js";

const response = { run: { id: 7 }, steps: [], findings: [], decisions: [], questions: [] } as never;
const testLogHref = (path: string): string => `/viewer/${path}`;
const mergeLatest = [{ role: "implement", state: "done" }, { role: "merge", state: "done" }];
const mergeRunning = [{ role: "implement", state: "done" }, { role: "merge", state: "running" }];
const laterRound = [...mergeLatest, { role: "fix", state: "done" }];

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

describe("ApproveAction visibility", () => {
  it("shows Approve for an awaiting-human run with no open question", () => {
    mount(<ApproveAction runId={7} state="awaiting-human" />);
    expect(labels()).toEqual([APPROVE_LABEL]);
  });

  it("shows nothing while a question is open", () => {
    mount(<ApproveAction runId={7} state="awaiting-human" openQuestion />);
    expect(container.innerHTML).toBe("");
  });

  it.each(["queued", "implement", "blocked", "merging", "done", "aborted"])("shows nothing for a %s run", (state) => {
    mount(<ApproveAction runId={7} state={state} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("ApproveAction confirm step", () => {
  it("sends nothing on the first click and asks for confirmation", async () => {
    const post = vi.fn<PostApprove>().mockResolvedValue(response);
    mount(<ApproveAction runId={7} state="awaiting-human" post={post} />);
    await click(button(APPROVE_LABEL));
    expect(post).not.toHaveBeenCalled();
    expect(labels()).toEqual([CONFIRM_APPROVE_LABEL, CANCEL_LABEL]);
  });

  it("Cancel returns to the Approve button without a request", async () => {
    const post = vi.fn<PostApprove>().mockResolvedValue(response);
    mount(<ApproveAction runId={7} state="awaiting-human" post={post} />);
    await click(button(APPROVE_LABEL));
    await click(button(CANCEL_LABEL));
    expect(labels()).toEqual([APPROVE_LABEL]);
    expect(post).not.toHaveBeenCalled();
  });

  it("Confirm posts the approval once and reports the response", async () => {
    const post = vi.fn<PostApprove>().mockResolvedValue(response);
    const onDone = vi.fn();
    mount(<ApproveAction runId={7} state="awaiting-human" post={post} onDone={onDone} />);
    await click(button(APPROVE_LABEL));
    await click(button(CONFIRM_APPROVE_LABEL));
    expect(post).toHaveBeenCalledExactlyOnceWith(7, "approve");
    expect(onDone).toHaveBeenCalledWith(response);
  });

  it("disables the buttons while the request is in flight", async () => {
    let finish!: (r: typeof response) => void;
    const post = vi.fn<PostApprove>().mockReturnValue(new Promise((resolve) => (finish = resolve)));
    mount(<ApproveAction runId={7} state="awaiting-human" post={post} />);
    await click(button(APPROVE_LABEL));
    await click(button(CONFIRM_APPROVE_LABEL));
    expect([...container.querySelectorAll("button")].every((b) => b.disabled)).toBe(true);
    await act(async () => finish(response));
  });

  it.each([
    ["not-awaiting-human", NOT_AWAITING_MESSAGE],
    ["open-question", OPEN_QUESTION_MESSAGE],
  ])("shows the message for a %s refusal and keeps Confirm usable", async (code, message) => {
    const post = vi.fn<PostApprove>().mockRejectedValue(new ApiError("server text", 409, code));
    mount(<ApproveAction runId={7} state="awaiting-human" post={post} />);
    await click(button(APPROVE_LABEL));
    await click(button(CONFIRM_APPROVE_LABEL));
    expect(container.querySelector("[role=alert]")!.textContent).toBe(message);
    expect(button(CONFIRM_APPROVE_LABEL).disabled).toBe(false);
  });

  it("hides the confirmation when the run leaves awaiting-human", async () => {
    mount(<ApproveAction runId={7} state="awaiting-human" />);
    await click(button(APPROVE_LABEL));
    act(() => root!.render(<ApproveAction runId={7} state="merging" />));
    expect(container.innerHTML).toBe("");
    act(() => root!.render(<ApproveAction runId={7} state="awaiting-human" />));
    expect(labels()).toEqual([APPROVE_LABEL]);
  });
});

describe("MergeStatus", () => {
  const refused: MergeOutput = {
    status: "refused",
    reason: "tests-failed",
    detail: "2 tests failed",
    files: ["src/a.ts", "src/b.ts"],
    testLog: "merge-tests.log",
  };
  const merged: MergeOutput = { status: "merged", mergeSha: "aaa111", closeSha: "bbb222", testsRan: true, testLog: "merge-tests.log" };

  it("shows the merging state live", () => {
    mount(<MergeStatus state="merging" merge={null} steps={mergeRunning} testLogHref={testLogHref} />);
    expect(container.textContent).toBe(MERGING_MESSAGE);
  });

  it("shows the refusal reason, detail, files and a test log link to the evidence viewer", () => {
    mount(<MergeStatus state="awaiting-human" steps={mergeLatest} merge={refused} testLogHref={testLogHref} />);
    expect(container.textContent).toContain(REFUSAL_REASON_LABELS["tests-failed"]);
    expect(container.textContent).toContain("2 tests failed");
    expect([...container.querySelectorAll("li")].map((li) => li.textContent)).toEqual(["src/a.ts", "src/b.ts"]);
    expect(container.querySelector("a")!.getAttribute("href")).toBe("/viewer/merge-tests.log");
  });

  it("omits the file list and test log when the refusal has none", () => {
    mount(<MergeStatus state="awaiting-human" steps={mergeLatest} merge={{ status: "refused", reason: "main-not-on-base", detail: "on branch dev" }} testLogHref={testLogHref} />);
    expect(container.querySelector("ul")).toBeNull();
    expect(container.querySelector("a")).toBeNull();
  });

  it("shows both commits after a merge", () => {
    mount(<MergeStatus state="done" steps={mergeLatest} merge={merged} testLogHref={testLogHref} />);
    expect(container.textContent).toContain("aaa111");
    expect(container.textContent).toContain("bbb222");
  });

  it("omits the close commit when there is none", () => {
    mount(<MergeStatus state="done" steps={mergeLatest} merge={{ ...merged, closeSha: null }} testLogHref={testLogHref} />);
    expect(container.textContent).not.toContain("close commit");
  });

  it("ignores a stale refusal once the run is merging again or a merge once it is not done", () => {
    mount(<MergeStatus state="awaiting-human" steps={mergeLatest} merge={merged} testLogHref={testLogHref} />);
    expect(container.innerHTML).toBe("");
    act(() => root!.render(<MergeStatus state="done" steps={mergeLatest} merge={refused} testLogHref={testLogHref} />));
    expect(container.innerHTML).toBe("");
  });

  it("says the merge is waiting while the run is merging and its merge step has not started", () => {
    mount(<MergeStatus state="merging" merge={refused} steps={mergeLatest} testLogHref={testLogHref} />);
    expect(container.textContent).toBe(MERGE_WAITING_MESSAGE);
    act(() => root!.render(<MergeStatus state="merging" merge={null} steps={[{ role: "implement", state: "done" }]} testLogHref={testLogHref} />));
    expect(container.textContent).toBe(MERGE_WAITING_MESSAGE);
  });

  it("shows no merge result once a later step follows the merge step", () => {
    mount(<MergeStatus state="awaiting-human" merge={refused} steps={laterRound} testLogHref={testLogHref} />);
    expect(container.innerHTML).toBe("");
    act(() => root!.render(<MergeStatus state="done" merge={merged} steps={laterRound} testLogHref={testLogHref} />));
    expect(container.innerHTML).toBe("");
  });

  it("shows the new reasons", () => {
    mount(<MergeStatus state="awaiting-human" steps={mergeLatest} merge={{ status: "refused", reason: "merge-failed", detail: "git failed" }} testLogHref={testLogHref} />);
    expect(container.textContent).toContain(REFUSAL_REASON_LABELS["merge-failed"]);
    act(() => root!.render(<MergeStatus state="awaiting-human" steps={mergeLatest} merge={{ status: "refused", reason: "uncommitted-changes", detail: "x", files: ["a.ts"] }} testLogHref={testLogHref} />));
    expect(container.textContent).toContain(REFUSAL_REASON_LABELS["uncommitted-changes"]);
  });

  it("shows nothing without a merge result", () => {
    mount(<MergeStatus state="awaiting-human" steps={mergeLatest} merge={null} testLogHref={testLogHref} />);
    expect(container.innerHTML).toBe("");
  });
});

describe("board card", () => {
  const card = (over: Parameters<typeof run>[0]) => <TaskCard projectSlug="alpha" task={task({ openRun: run(over) })} />;

  it("has an Approve button on an awaiting-human run", () => {
    mount(card({ state: "awaiting-human" }));
    expect(labels()).toEqual([APPROVE_LABEL]);
  });

  it("has no Approve button while a question is open", () => {
    mount(card({ state: "awaiting-human", openQuestion: true }));
    expect(labels()).toEqual([]);
  });

  it("shows the queue position of a queued run", () => {
    mount(card({ state: "queued", queuePosition: 2 }));
    expect(container.querySelector(".status-pill")!.textContent).toBe("Queued");
    expect(container.querySelector(".card-run")!.textContent).toContain("#2 in queue");
  });

  it("shows a queued run without a position as plain queued", () => {
    mount(card({ state: "queued" }));
    expect(container.querySelector(".status-pill")!.textContent).toBe("Queued");
    expect(container.querySelector(".card-run")!.textContent).not.toContain("in queue");
  });

  it("shows a merging run as active with no actions", () => {
    mount(card({ state: "merging" }));
    expect(labels()).toEqual([]);
    expect(container.querySelector(".status-teal")!.textContent).toContain("Working");
    expect(container.querySelector(".card-needs-you")).toBeNull();
  });
});
