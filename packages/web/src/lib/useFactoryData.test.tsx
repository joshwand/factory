// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { project, run, task } from "./fixtures.js";
import { useFactoryData, type FactoryData } from "./useFactoryData.js";

type Listener = (event: MessageEvent) => void;
class FakeEventSource {
  static last: FakeEventSource | undefined;
  readyState = 1;
  listeners = new Map<string, Listener>();
  constructor() {
    FakeEventSource.last = this;
  }
  addEventListener(type: string, listener: Listener): void {
    this.listeners.set(type, listener);
  }
  close(): void {}
  emit(type: string, data?: unknown): void {
    this.listeners.get(type)?.({ data: JSON.stringify(data) } as MessageEvent);
  }
}

let root: Root | undefined;
let container: HTMLElement;
let latest: FactoryData | undefined;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  container?.remove();
  vi.unstubAllGlobals();
});

function Probe() {
  latest = useFactoryData(undefined);
  return null;
}

describe("useFactoryData build status", () => {
  it("loads the status when the stream opens and follows factoryd messages", async () => {
    const pending = { pending: true, detectedAt: 5, autoRestart: true, restarting: false, error: null };
    vi.stubGlobal("EventSource", FakeEventSource);
    vi.stubGlobal("fetch", async (url: string) => {
      const json = (body: unknown): Response => new Response(JSON.stringify(body));
      if (url === "/api/factoryd") return json({ version: "v1", build: pending });
      if (url.startsWith("/api/projects")) return json({ projects: [] });
      return json({ runs: [] });
    });
    container = document.createElement("div");
    root = createRoot(container);
    await act(async () => root!.render(<Probe />));
    expect(latest!.state.build).toBeNull();
    await act(async () => FakeEventSource.last!.emit("open"));
    expect(latest!.state.build).toEqual(pending);

    const gone = { pending: false, detectedAt: null, autoRestart: true, restarting: false, error: null };
    await act(async () => FakeEventSource.last!.emit("factoryd", { kind: "factoryd", build: gone }));
    expect(latest!.state.build).toEqual(gone);
  });

  it("leaves the status unset without an error banner when the route fails", async () => {
    vi.stubGlobal("EventSource", FakeEventSource);
    vi.stubGlobal("fetch", async (url: string) => {
      if (url === "/api/factoryd") return new Response("{}", { status: 404 });
      if (url.startsWith("/api/projects")) return new Response(JSON.stringify({ projects: [] }));
      return new Response(JSON.stringify({ runs: [] }));
    });
    container = document.createElement("div");
    root = createRoot(container);
    await act(async () => root!.render(<Probe />));
    await act(async () => FakeEventSource.last!.emit("open"));
    expect(latest!.state.build).toBeNull();
    expect(latest!.error).toBeUndefined();
  });
});

describe("useFactoryData", () => {
  it("refetches the project's tasks when a known run moves to awaiting-human, which brings the new question onto the board", async () => {
    const taskFetches: number[] = [];
    let questions: { id: number; question: string }[] = [];
    vi.stubGlobal("EventSource", FakeEventSource);
    vi.stubGlobal("fetch", async (url: string) => {
      const json = (body: unknown): Response => new Response(JSON.stringify(body));
      if (url.endsWith("/tasks")) {
        taskFetches.push(1);
        const open = run({ id: 3, state: questions.length > 0 ? "awaiting-human" : "implement", openQuestion: questions.length > 0, openQuestions: questions });
        return json({ tasks: [task({ openRun: open })] });
      }
      if (url.startsWith("/api/projects")) return json({ projects: [project()] });
      return json({ runs: [run({ id: 3 })] });
    });
    container = document.createElement("div");
    root = createRoot(container);
    await act(async () => root!.render(<Probe />));
    await act(async () => FakeEventSource.last!.emit("open"));
    expect(taskFetches).toHaveLength(1);

    questions = [{ id: 1, question: "Which database?" }];
    await act(async () => FakeEventSource.last!.emit("run", { kind: "run", id: 3, projectSlug: "alpha", taskId: "TASK-1", state: "awaiting-human", outcome: null, updatedAt: 2_000_000 }));
    expect(taskFetches).toHaveLength(2);
    expect(latest!.state.tasks.alpha?.[0]?.openRun?.openQuestions).toEqual(questions);

    await act(async () => FakeEventSource.last!.emit("run", { kind: "run", id: 3, projectSlug: "alpha", taskId: "TASK-1", state: "implement", outcome: null, updatedAt: 3_000_000 }));
    expect(taskFetches).toHaveLength(2);
  });
});
