// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ApiError, postRunAction } from "../lib/api.js";
import type { RunSummary, TaskItem } from "../lib/types.js";
import {
  BlockedActions,
  INVALID_BUDGET_MESSAGE,
  INVALID_MINUTES_MESSAGE,
  INVALID_TURNS_MESSAGE,
  NOT_BLOCKED_MESSAGE,
  NO_REASON_MESSAGE,
  SIGN_IN_MESSAGE,
  STOPPING_MESSAGE,
  UNREACHABLE_MESSAGE,
  WORKING_LABEL,
  actionErrorMessage,
  parseResumeLimits,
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
    expect(buttons().map((b) => b.textContent)).toEqual(["Abort", "Retry", "Resume"]);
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

describe("Resume", () => {
  const fill = (label: string, value: string): void => {
    const input = [...container.querySelectorAll("label")].find((l) => l.textContent?.startsWith(label))!.querySelector("input")!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  it("posts a resume with no limits when the limit fields are empty", async () => {
    const post = vi.fn<PostRunAction>().mockResolvedValue(response);
    const onDone = vi.fn();
    mount(<BlockedActions runId={7} state="blocked" reason={REASON} post={post} onDone={onDone} />);
    await click(button("Resume"));
    expect(post).toHaveBeenCalledExactlyOnceWith(7, "resume", {});
    expect(onDone).toHaveBeenCalledWith("resume", response);
  });

  it("posts the turns, minutes and budget typed into the limit fields", async () => {
    const post = vi.fn<PostRunAction>().mockResolvedValue(response);
    mount(<BlockedActions runId={7} state="blocked" reason={REASON} post={post} />);
    fill("Turns", "250");
    fill("Minutes", "90.5");
    fill("Add to run budget", "3");
    await click(button("Resume"));
    expect(post).toHaveBeenCalledExactlyOnceWith(7, "resume", { turns: 250, minutes: 90.5, budgetUsd: 3 });
  });

  it("shows a message and sends nothing for an invalid limit", async () => {
    const post = vi.fn<PostRunAction>().mockResolvedValue(response);
    mount(<BlockedActions runId={7} state="blocked" reason={REASON} post={post} />);
    fill("Turns", "0");
    await click(button("Resume"));
    expect(container.querySelector("[role=alert]")!.textContent).toBe(INVALID_TURNS_MESSAGE);
    expect(post).not.toHaveBeenCalled();
  });

  it("shows the server's refusal and keeps the buttons usable", async () => {
    const post = vi.fn<PostRunAction>().mockRejectedValue(new ApiError("run 7 is queued, not blocked", 409, "not-blocked"));
    mount(<BlockedActions runId={7} state="blocked" reason={REASON} post={post} />);
    await click(button("Resume"));
    expect(container.querySelector("[role=alert]")!.textContent).toBe(NOT_BLOCKED_MESSAGE);
    expect(button("Resume").disabled).toBe(false);
  });

  it("shows Working... on Resume while the request is in flight and disables every button", async () => {
    let finish!: (r: typeof response) => void;
    const post = vi.fn<PostRunAction>().mockReturnValue(new Promise((resolve) => (finish = resolve)));
    mount(<BlockedActions runId={7} state="blocked" reason={REASON} post={post} />);
    await click(button("Resume"));
    expect(buttons().map((b) => b.textContent)).toEqual(["Abort", "Retry", WORKING_LABEL]);
    expect(buttons().every((b) => b.disabled)).toBe(true);
    await act(async () => finish(response));
    expect(button("Resume").disabled).toBe(false);
  });
});

describe("parseResumeLimits", () => {
  it("leaves out empty fields and parses the rest", () => {
    expect(parseResumeLimits({ turns: "", minutes: " ", budget: "" })).toEqual({});
    expect(parseResumeLimits({ turns: "200", minutes: "1.5", budget: "0.25" })).toEqual({ turns: 200, minutes: 1.5, budgetUsd: 0.25 });
  });

  it.each([
    [{ turns: "1.5", minutes: "", budget: "" }, INVALID_TURNS_MESSAGE],
    [{ turns: "-2", minutes: "", budget: "" }, INVALID_TURNS_MESSAGE],
    [{ turns: "", minutes: "0", budget: "" }, INVALID_MINUTES_MESSAGE],
    [{ turns: "", minutes: "abc", budget: "" }, INVALID_MINUTES_MESSAGE],
    [{ turns: "", minutes: "", budget: "0" }, INVALID_BUDGET_MESSAGE],
    [{ turns: "", minutes: "", budget: "1e3" }, INVALID_BUDGET_MESSAGE],
  ])("rejects %j", (fields, message) => {
    expect(parseResumeLimits(fields)).toBe(message);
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

describe("postRunAction with a body", () => {
  it("sends the limits as JSON", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify({ run: { id: 7 } }), { status: 200 }));
    await postRunAction(7, "resume", fetcher, { turns: 200, budgetUsd: 2 });
    const [path, init] = fetcher.mock.calls[0]!;
    expect(path).toBe("/api/runs/7/resume");
    expect(init.headers).toMatchObject({ "Content-Type": "application/json" });
    expect(JSON.parse(init.body)).toEqual({ turns: 200, budgetUsd: 2 });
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
    expect(buttons().map((b) => b.textContent)).toEqual(["Abort", "Retry", "Resume"]);
  });

  it("shows no actions on a run that is not blocked", () => {
    mount(<TaskCard projectSlug="a" task={task("implement")} />);
    expect(buttons()).toEqual([]);
  });
});
