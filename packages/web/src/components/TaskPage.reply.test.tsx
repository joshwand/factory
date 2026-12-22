// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { run } from "../lib/fixtures.js";
import { emptyState } from "../lib/state.js";
import type { QuestionRecord, RunResponse, StepRecord } from "../lib/types.js";
import { TaskPage } from "./TaskPage.js";

const RUN_A = 1;
const RUN_B = 2;
const NOW = 2_000_000;
const runA = run({ id: RUN_A, runNumber: 1, state: "awaiting-human" });
const runB = run({ id: RUN_B, runNumber: 2, state: "implement" });
const question: QuestionRecord = { id: 1, stepId: 4, question: "Which branch?", askedAt: 1_000_000, reply: null, repliedAt: null, open: true };
const step = (role: string): StepRecord => ({ id: 1, runId: 1, ordinal: 1, role, state: "done", startedAt: null, endedAt: null, model: null, sessionId: null, turns: null, durationMs: null, costUsd: 0, exitSubtype: null }) as unknown as StepRecord;
const runResponse = (r: typeof runA, over: Partial<RunResponse> = {}): RunResponse => ({ run: r, steps: [], findings: [], decisions: [], questions: [], ...over });
const taskResponse = { project: { id: 1, slug: "alpha" }, task: { taskId: "TASK-1", title: "T", status: "In Progress" }, detail: null, detailError: null, hold: null, runs: [runA, runB] };

let root: Root | undefined;
let container: HTMLElement;
let runGets: Record<number, number>;
let replyResolve: (response: Response) => void;
let currentRunA: RunResponse;

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(() => {
  runGets = { [RUN_A]: 0, [RUN_B]: 0 };
  currentRunA = runResponse(runA, { questions: [question] });
  vi.stubGlobal(
    "fetch",
    vi.fn((path: string, init?: RequestInit) => {
      if (init?.method === "POST") return new Promise<Response>((resolve) => (replyResolve = resolve));
      const runMatch = /^\/api\/runs\/(\d+)$/.exec(path);
      if (runMatch) {
        const id = Number(runMatch[1]);
        runGets[id] = (runGets[id] ?? 0) + 1;
        return Promise.resolve(json(id === RUN_A ? currentRunA : runResponse(runB, { steps: [step("run-b-step")] })));
      }
      if (path.endsWith("/tasks/TASK-1")) return Promise.resolve(json(taskResponse));
      return Promise.resolve(json({ error: { code: "not-found", message: "no" } }, 404));
    }),
  );
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  container?.remove();
  vi.unstubAllGlobals();
});

async function render(runId: number): Promise<void> {
  const element = <TaskPage route={{ page: "task", project: "alpha", taskId: "TASK-1", run: runId }} state={emptyState} now={NOW} />;
  await act(async () => {
    if (root === undefined) {
      container = document.createElement("div");
      document.body.appendChild(container);
      root = createRoot(container);
    }
    root.render(element);
  });
}

async function sendReply(text: string): Promise<void> {
  const textarea = container.querySelector("textarea")!;
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(textarea, text);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    container.querySelector<HTMLButtonElement>("button[type=submit]")!.click();
  });
}

describe("TaskPage reply", () => {
  it("refetches the shown run after a successful reply and shows the fresh copy", async () => {
    await render(RUN_A);
    expect(runGets[RUN_A]).toBe(1);
    await sendReply("Use main");
    currentRunA = runResponse(runA, { questions: [{ ...question, open: false, reply: "Use main", repliedAt: 3_000_000 }], steps: [step("run-a-step")] });
    await act(async () => replyResolve(json(currentRunA)));
    expect(runGets[RUN_A]).toBe(2);
    expect(container.textContent).toContain("run-a-step");
    expect(container.querySelector(".question-reply")?.textContent).toBe("Use main");
  });

  it("does not let a reply that resolves after switching runs change the shown run or refetch", async () => {
    await render(RUN_A);
    await sendReply("Use main");
    await render(RUN_B);
    expect(container.textContent).toContain("run-b-step");
    const getsBefore = { ...runGets };
    await act(async () => replyResolve(json(runResponse(runA, { steps: [step("run-a-step")] }))));
    expect(runGets).toEqual(getsBefore);
    expect(container.textContent).toContain("run-b-step");
    expect(container.textContent).not.toContain("run-a-step");
  });

  it("renders the Diff section after Steps and Decisions, as the last section", async () => {
    await render(RUN_A);
    const headings = [...container.querySelectorAll(".task-section > h3")].map((h) => h.textContent);
    expect(headings).toContain("Diff");
    expect(headings.indexOf("Diff")).toBe(headings.length - 1);
    expect(headings.indexOf("Diff")).toBeGreaterThan(headings.indexOf("Steps"));
    expect(headings.indexOf("Diff")).toBeGreaterThan(headings.indexOf("Decisions"));
  });
});

describe("TaskPage Resolve merge conflicts", () => {
  const BUTTON = "Resolve merge conflicts";
  const mergeRefused = (reason: string) => ({ status: "refused", reason, detail: "d", files: ["a.txt"] }) as never;
  const hasButton = (): boolean => [...container.querySelectorAll("button")].some((b) => b.textContent === BUTTON);

  it("shows the button next to Send back when the newest step is a merge refused for a conflict", async () => {
    currentRunA = runResponse(runA, { steps: [step("merge")], merge: mergeRefused("conflict") });
    await render(RUN_A);
    expect(hasButton()).toBe(true);
    expect([...container.querySelectorAll("button")].some((b) => b.textContent === "Send back")).toBe(true);
  });

  it.each(["tests-failed", "main-not-on-base", "local-changes", "uncommitted-changes", "merge-failed", "target-checked-out"])("shows no button for a %s refusal", async (reason) => {
    currentRunA = runResponse(runA, { steps: [step("merge")], merge: mergeRefused(reason) });
    await render(RUN_A);
    expect(hasButton()).toBe(false);
  });

  it("shows no button when a later step follows the refused merge or the run is in another state", async () => {
    currentRunA = runResponse(runA, { steps: [step("merge"), step("verify")], merge: mergeRefused("conflict") });
    await render(RUN_A);
    expect(hasButton()).toBe(false);
    currentRunA = runResponse(runA, { steps: [step("merge")], merge: mergeRefused("conflict") });
    await render(RUN_B);
    expect(hasButton()).toBe(false);
  });
});

describe("TaskPage table of contents", () => {
  /** The nav follows the content on the next animation frame after it changes. */
  const renderAndSettle = async (runId: number): Promise<void> => {
    await render(runId);
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });
  };
  const navLinks = (): HTMLAnchorElement[] => [...container.querySelectorAll<HTMLAnchorElement>('nav[aria-label="Page sections"] a')];

  it("lists each section heading and every link has a target", async () => {
    await renderAndSettle(RUN_A);
    const links = navLinks();
    const headings = [...container.querySelectorAll(".task-content section.task-section")].map((s) => s.querySelector("h3")?.textContent);
    expect(links.map((a) => a.textContent)).toEqual(headings);
    for (const a of links) expect(container.querySelector(a.getAttribute("href")!), a.textContent ?? "").not.toBeNull();
  });

  it("has no entry for a section with no heading when every question is answered", async () => {
    const answered: QuestionRecord = { ...question, open: false, reply: "main", repliedAt: 1_500_000 };
    currentRunA = runResponse(runA, { questions: [answered] });
    await renderAndSettle(RUN_A);
    const labels = navLinks().map((a) => a.textContent);
    expect(labels).not.toContain("Question from the agent");
    expect(labels).toContain("Questions");
  });

  it("lists the open question box under its own heading", async () => {
    await renderAndSettle(RUN_A);
    expect(navLinks().map((a) => a.textContent)).toContain("Question from the agent");
  });
});
