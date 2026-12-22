// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { run, task } from "../lib/fixtures.js";
import { TaskCard } from "./TaskCard.js";

const card = (targetBranch: string | null | undefined) => (
  <TaskCard projectSlug="alpha" task={task({ openRun: run({ state: "implement", targetBranch }) })} />
);

describe("TaskCard target branch", () => {
  it("shows the branch the open run merges into", () => {
    expect(renderToString(card("feature/TASK-9"))).toContain("into feature/TASK-9");
  });

  it("shows nothing when the run has no stored target", () => {
    expect(renderToString(card(null))).not.toContain("into ");
  });
});

const withState = (state: string) => renderToString(<TaskCard projectSlug="alpha" task={task({ openRun: run({ state }) })} />);

describe("TaskCard status pill", () => {
  it("shows a working run as a teal pill with a ring and the role once, with the active card", () => {
    const html = withState("implement");
    expect(html).toContain("status-teal");
    expect(html).toContain("status-ring");
    expect(html).toContain("card-active");
    expect(html).not.toContain("step: implement");
    expect(html).not.toContain("chip-active");
  });

  it("shows a queued run as a grey pill with no ring and no active card", () => {
    const html = withState("queued");
    expect(html).toContain("status-grey");
    expect(html).toContain("Queued");
    expect(html).not.toContain("status-ring");
    expect(html).not.toContain("card-active");
  });

  it("shows an awaiting-human run as the orange Ready for your review pill", () => {
    const html = withState("awaiting-human");
    expect(html).toContain("status-orange");
    expect(html).toContain("Ready for your review");
    expect(html).toContain("step: implement");
    expect(html).not.toContain("card-active");
  });

  it("shows a blocked run as a red pill naming the blocked step", () => {
    const html = withState("blocked");
    expect(html).toContain("status-red");
    expect(html).toContain("Blocked");
    expect(html).toContain("implement");
  });

  it("falls back to the state chip when the daemon sends no status", () => {
    const html = renderToString(<TaskCard projectSlug="alpha" task={task({ openRun: run({ state: "implement", status: undefined }) })} />);
    expect(html).toContain("chip-active");
    expect(html).not.toContain("status-pill");
  });
});

describe("TaskCard header", () => {
  it("links the task id and title without a project chip", () => {
    const html = renderToString(<TaskCard projectSlug="alpha" task={task({ taskId: "TASK-9", title: "Do the thing" })} />);
    expect(html).toContain("TASK-9");
    expect(html).toContain("Do the thing");
    expect(html).not.toContain("chip-project");
    expect(html).not.toContain(">alpha<");
  });
});

describe("TaskCard clock", () => {
  beforeAll(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  });

  const waitText = (state: string, since: number): string => {
    const container = document.createElement("div");
    const root = createRoot(container);
    const openRun = run({ state, status: state === "awaiting-human" ? { kind: "ready", since } : { kind: "blocked", step: "implement", at: since } });
    act(() => root.render(<TaskCard projectSlug="alpha" task={task({ openRun })} />));
    const read = () => container.querySelector(".status-pill")!.textContent ?? "";
    vi.advanceTimersByTime(0);
    const before = read();
    act(() => void vi.advanceTimersByTime(65_000));
    const after = read();
    act(() => root.unmount());
    return `${before}|${after}`;
  };

  it("advances the waiting time of a ready card", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(10_000_000);
      expect(waitText("awaiting-human", 10_000_000)).toBe("Ready for your review·waiting 0s|Ready for your review·waiting 1m 05s");
    } finally {
      vi.useRealTimers();
    }
  });

  it("starts no timer for a blocked card", () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(10_000_000);
      expect(vi.getTimerCount()).toBe(0);
      waitText("blocked", 10_000_000);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("TaskCard Resolve merge conflicts", () => {
  const refusedCard = (reason: string, state = "awaiting-human") => (
    <TaskCard projectSlug="alpha" task={task({ openRun: run({ state, status: { kind: "merge-refused", reason, since: 1 } as never }) })} />
  );

  it("shows the button next to Approve for a merge refused for a conflict", () => {
    const html = renderToString(refusedCard("conflict"));
    expect(html).toContain("Resolve merge conflicts");
    expect(html).toContain("Approve");
  });

  it.each(["tests-failed", "main-not-on-base", "local-changes", "uncommitted-changes", "merge-failed", "target-checked-out"])("shows no button for a %s refusal", (reason) => {
    expect(renderToString(refusedCard(reason))).not.toContain("Resolve merge conflicts");
  });

  it("shows no button for a run in another state or without a refusal", () => {
    expect(renderToString(refusedCard("conflict", "fix"))).not.toContain("Resolve merge conflicts");
    expect(withState("awaiting-human")).not.toContain("Resolve merge conflicts");
  });

  it("opens the guidance box inside the card without following the task link", async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const pushed = vi.fn();
    window.addEventListener("hashchange", pushed);
    const before = window.location.href;
    await act(async () => root.render(<ul>{refusedCard("conflict")}</ul>));
    const open = [...container.querySelectorAll("button")].find((b) => b.textContent === "Resolve merge conflicts")!;
    await act(async () => open.click());
    const textarea = container.querySelector("textarea")!;
    expect(container.querySelector("li")!.contains(textarea)).toBe(true);
    await act(async () => {
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
      textarea.click();
    });
    expect(window.location.href).toBe(before);
    expect(pushed).not.toHaveBeenCalled();
    await act(async () => root.unmount());
    container.remove();
  });
});
