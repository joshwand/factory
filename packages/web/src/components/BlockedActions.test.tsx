// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ApiError, postRunAction } from "../lib/api.js";
import type { RunSummary, TaskItem } from "../lib/types.js";
import {
  BlockedActions,
  NOT_BLOCKED_MESSAGE,
  NO_REASON_MESSAGE,
  SIGN_IN_MESSAGE,
  STOPPING_MESSAGE,
  UNREACHABLE_MESSAGE,
  WORKING_LABEL,
  actionErrorMessage,
  type PostRunAction,
} from "./BlockedActions.js";
import { TaskCard } from "./TaskCard.js";

const REASON = "factory turn limit reached";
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

const buttons = (): HTMLButtonElement[] => [...container.querySelectorAll("button")];
const button = (label: string): HTMLButtonElement => buttons().find((b) => b.textContent === label)!;
const click = async (b: HTMLButtonElement): Promise<void> => {
  await act(async () => {
    b.click();
  });
};

describe("BlockedActions", () => {
  it("shows the block reason with Abort and Retry for a blocked run", () => {
    mount(<BlockedActions runId={7} state="blocked" reason={REASON} />);
    expect(container.textContent).toContain(REASON);
    expect(buttons().map((b) => b.textContent)).toEqual(["Abort", "Retry"]);
  });

  it("says when no reason was recorded", () => {
    mount(<BlockedActions runId={7} state="blocked" reason={null} />);
    expect(container.textContent).toContain(NO_REASON_MESSAGE);
  });

  it.each(["queued", "implement", "awaiting-human", "aborted", "done"])("renders nothing for a %s run", (state) => {
    mount(<BlockedActions runId={7} state={state} reason={REASON} />);
    expect(container.innerHTML).toBe("");
  });

  it.each([
    ["Abort", "abort"],
    ["Retry", "retry"],
  ] as const)("%s posts the action for the run and reports the response", async (label, action) => {
    const post = vi.fn<PostRunAction>().mockResolvedValue(response);
    const onDone = vi.fn();
    mount(<BlockedActions runId={7} state="blocked" reason={REASON} post={post} onDone={onDone} />);
    await click(button(label));
    expect(post).toHaveBeenCalledExactlyOnceWith(7, action);
    expect(onDone).toHaveBeenCalledWith(action, response);
  });

  it("disables both buttons while a request is in flight, so a double click sends one request", async () => {
    let finish!: (r: typeof response) => void;
    const post = vi.fn<PostRunAction>().mockReturnValue(new Promise((resolve) => (finish = resolve)));
    mount(<BlockedActions runId={7} state="blocked" reason={REASON} post={post} />);
    await click(button("Abort"));
    expect(button(WORKING_LABEL).disabled).toBe(true);
    expect(button("Retry").disabled).toBe(true);
    await click(button("Retry"));
    expect(post).toHaveBeenCalledTimes(1);
    await act(async () => finish(response));
    expect(button("Abort").disabled).toBe(false);
  });

  it("shows the message for a refused action and keeps the buttons usable", async () => {
    const post = vi.fn<PostRunAction>().mockRejectedValue(new ApiError("run 7 is queued, not blocked", 409, "not-blocked"));
    mount(<BlockedActions runId={7} state="blocked" reason={REASON} post={post} />);
    await click(button("Retry"));
    expect(container.querySelector("[role=alert]")!.textContent).toBe(NOT_BLOCKED_MESSAGE);
    expect(button("Retry").disabled).toBe(false);
  });
});

describe("actionErrorMessage", () => {
  it("maps codes and statuses, never message text", () => {
    expect(actionErrorMessage(new ApiError("x", 503, "stopping"))).toBe(STOPPING_MESSAGE);
    expect(actionErrorMessage(new ApiError("x", 401))).toBe(SIGN_IN_MESSAGE);
    expect(actionErrorMessage(new ApiError("x"))).toBe(UNREACHABLE_MESSAGE);
    expect(actionErrorMessage(new ApiError("boom", 500))).toBe("boom");
  });
});

describe("postRunAction", () => {
  it("POSTs to the run's action path and returns the JSON", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ run: { id: 7 }, newRunId: 9 }), { status: 200 }));
    const result = await postRunAction(7, "retry", fetcher);
    expect(fetcher).toHaveBeenCalledWith("/api/runs/7/retry", expect.objectContaining({ method: "POST" }));
    expect(result.newRunId).toBe(9);
  });

  it("throws an ApiError carrying the server's code", async () => {
    const body = JSON.stringify({ error: { code: "not-blocked", message: "run 7 is queued, not blocked" } });
    const fetcher = vi.fn().mockResolvedValue(new Response(body, { status: 409 }));
    await expect(postRunAction(7, "abort", fetcher)).rejects.toMatchObject({ status: 409, code: "not-blocked", message: "run 7 is queued, not blocked" });
  });
});

describe("board card", () => {
  const run = (state: string): RunSummary => ({
    id: 7, projectSlug: "a", taskId: "TASK-1", runNumber: 1, state, outcome: REASON, branch: null, currentStepRole: null, createdAt: 0, updatedAt: 0, elapsedMs: 0, costUsd: 0,
  });
  const task = (state: string): TaskItem => ({ projectId: 1, taskId: "TASK-1", status: "In Progress", assignees: [], title: "T", updatedAt: 0, hold: null, openRun: run(state) });

  it("shows the reason and both actions on a blocked run", () => {
    mount(<TaskCard projectSlug="a" task={task("blocked")} />);
    expect(container.textContent).toContain(REASON);
    expect(buttons().map((b) => b.textContent)).toEqual(["Abort", "Retry"]);
  });

  it("shows no actions on a run that is not blocked", () => {
    mount(<TaskCard projectSlug="a" task={task("awaiting-human")} />);
    expect(buttons()).toEqual([]);
  });
});
