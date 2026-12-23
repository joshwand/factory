// @vitest-environment jsdom
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ApiError } from "../lib/api.js";
import { run, task } from "../lib/fixtures.js";
import type { TaskResponse } from "../lib/types.js";
import {
  ASSIGN_ALREADY_MESSAGE,
  ASSIGN_ASSIGNED_MESSAGE,
  ASSIGN_TO_FACTORY_LABEL,
  AssignToFactoryAction,
  type PostAssignToFactory,
} from "./AssignToFactoryAction.js";
import { TaskCard } from "./TaskCard.js";
import { Header } from "./TaskPage.js";
import { WORKING_LABEL } from "./BlockedActions.js";

const accepted = { taskId: "TASK-1", assignees: ["@factory"], status: "Up Next", held: false };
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
const button = (): HTMLButtonElement | undefined => [...container.querySelectorAll("button")].find((b) => b.textContent === ASSIGN_TO_FACTORY_LABEL || b.textContent === WORKING_LABEL);
const click = async (b: HTMLButtonElement): Promise<void> => {
  await act(async () => {
    b.click();
  });
};
const props = { project: "alpha", taskId: "TASK-1", status: "To Do", assignees: [] as string[], doneStatus: "Done", hasOpenRun: false };

describe("AssignToFactoryAction", () => {
  it("renders nothing for a done, assigned or open-run task", () => {
    for (const change of [{ status: "Done" }, { assignees: ["@factory"] }, { hasOpenRun: true }]) {
      mount(<AssignToFactoryAction {...props} {...change} post={vi.fn()} />);
      expect(container.innerHTML).toBe("");
      act(() => root!.unmount());
      container.remove();
    }
  });

  it("posts once, ignores a second click while working, then shows the outcome and hides the button", async () => {
    let finish!: (r: typeof accepted) => void;
    const post = vi.fn<PostAssignToFactory>(() => new Promise((resolve) => (finish = resolve)));
    const onDone = vi.fn();
    mount(<AssignToFactoryAction {...props} post={post} onDone={onDone} />);
    await click(button()!);
    expect(button()!.textContent).toBe(WORKING_LABEL);
    expect(button()!.disabled).toBe(true);
    await click(button()!);
    expect(post).toHaveBeenCalledTimes(1);
    expect(post).toHaveBeenCalledWith("alpha", "TASK-1");
    await act(async () => finish(accepted));
    expect(button()).toBeUndefined();
    expect(container.textContent).toContain(ASSIGN_ASSIGNED_MESSAGE);
    expect(onDone).toHaveBeenCalledWith(accepted);
  });

  it("says the change is queued when the server held the write", async () => {
    const post = vi.fn<PostAssignToFactory>(async () => ({ ...accepted, held: true, branch: "main" }));
    mount(<AssignToFactoryAction {...props} post={post} />);
    await click(button()!);
    expect(container.textContent).toContain("Queued until main is back on main");
    expect(container.textContent).not.toContain(ASSIGN_ASSIGNED_MESSAGE);
  });

  it("shows a failure and leaves the button usable", async () => {
    const post = vi.fn<PostAssignToFactory>(async () => {
      throw new ApiError("refused", 409, "already-assigned");
    });
    mount(<AssignToFactoryAction {...props} post={post} />);
    await click(button()!);
    expect(container.textContent).toContain(ASSIGN_ALREADY_MESSAGE);
    expect(button()!.disabled).toBe(false);
    await click(button()!);
    expect(post).toHaveBeenCalledTimes(2);
  });
});

describe("Assign to factory placement", () => {
  const card = (change: Partial<{ status: string; assignees: string[]; open: boolean }>, doneStatus = "Done") =>
    renderToString(
      <TaskCard
        projectSlug="alpha"
        doneStatus={doneStatus}
        task={task({ status: change.status ?? "To Do", assignees: change.assignees ?? [], openRun: change.open ? run({ state: "implement" }) : null })}
      />,
    );
  it("is on the board card only when eligible", () => {
    expect(card({})).toContain(ASSIGN_TO_FACTORY_LABEL);
    expect(card({ status: "Done" })).not.toContain(ASSIGN_TO_FACTORY_LABEL);
    expect(card({ assignees: ["@factory"] })).not.toContain(ASSIGN_TO_FACTORY_LABEL);
    expect(card({ open: true })).not.toContain(ASSIGN_TO_FACTORY_LABEL);
  });

  const header = (change: Partial<{ status: string; assignees: string[]; runState: string }>) =>
    renderToString(
      <Header
        project="alpha"
        taskId="TASK-1"
        doneStatus="Done"
        task={
          {
            task: task({ status: change.status ?? "To Do", assignees: change.assignees ?? [] }),
            hold: null,
            runs: change.runState ? [run({ state: change.runState })] : [],
          } as unknown as TaskResponse
        }
      />,
    );
  it("is in the task page header only when eligible", () => {
    expect(header({})).toContain(ASSIGN_TO_FACTORY_LABEL);
    expect(header({ status: "Done" })).not.toContain(ASSIGN_TO_FACTORY_LABEL);
    expect(header({ assignees: ["@factory"] })).not.toContain(ASSIGN_TO_FACTORY_LABEL);
    expect(header({ runState: "implement" })).not.toContain(ASSIGN_TO_FACTORY_LABEL);
    expect(header({ runState: "done" })).toContain(ASSIGN_TO_FACTORY_LABEL);
  });

  it("is hidden until hover or focus by the stylesheet", async () => {
    const { readFileSync } = await import("node:fs");
    const css = readFileSync(`${process.cwd()}/src/styles.css`, "utf8");
    expect(css).toMatch(/\.card \.assign-factory-button\s*{[^}]*position: absolute;[^}]*opacity: 0;/);
    expect(css).toMatch(/\.card:hover \.assign-factory-button,\s*\.card:focus-within \.assign-factory-button/);
  });
});

describe("assignment overrides follow the reloaded task", () => {
  const taskResponse = (change: { status: string; assignees: string[]; updatedAt: number }): TaskResponse =>
    ({ task: task(change), hold: null, runs: [] }) as unknown as TaskResponse;
  const chips = (): string => [...container.querySelectorAll(".chip")].map((c) => c.textContent).join("|");

  it("header shows the response until the task changes, then the reloaded status", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(accepted), { status: 200 })));
    const before = { status: "To Do", assignees: [] as string[], updatedAt: 1 };
    mount(<Header project="alpha" taskId="TASK-1" doneStatus="Done" task={taskResponse(before)} />);
    await click(button()!);
    expect(chips()).toContain("Up Next");
    expect(chips()).toContain("@factory");
    act(() => root!.render(<Header project="alpha" taskId="TASK-1" doneStatus="Done" task={taskResponse({ status: "In Progress", assignees: ["@factory"], updatedAt: 2 })} />));
    expect(chips()).toContain("In Progress");
    expect(chips()).not.toContain("Up Next");
    act(() => root!.render(<Header project="alpha" taskId="TASK-1" doneStatus="Done" task={taskResponse({ status: "In Progress", assignees: [], updatedAt: 3 })} />));
    expect(chips()).not.toContain("@factory");
    vi.unstubAllGlobals();
  });

  it("uses the project's trigger assignee for eligibility and the chip", () => {
    const html = (assignees: string[]) =>
      renderToString(<TaskCard projectSlug="alpha" doneStatus="Done" triggerAssignee="@bot" task={task({ status: "To Do", assignees, openRun: null })} />);
    expect(html(["@bot"])).not.toContain(ASSIGN_TO_FACTORY_LABEL);
    expect(html(["@bot"])).toContain("chip-factory");
    expect(html(["@factory"])).toContain(ASSIGN_TO_FACTORY_LABEL);
  });
});

describe("held assignment status line", () => {
  it("is dropped once the task changes, so the button returns", async () => {
    const post = vi.fn<PostAssignToFactory>(async () => ({ ...accepted, held: true, branch: "main" }));
    mount(<AssignToFactoryAction {...props} taskVersion={1} post={post} />);
    await click(button()!);
    expect(container.textContent).toContain("Queued until main is back on main");
    act(() => root!.render(<AssignToFactoryAction {...props} taskVersion={2} post={post} />));
    expect(container.textContent).not.toContain("Queued");
    expect(button()).toBeDefined();
  });
});
