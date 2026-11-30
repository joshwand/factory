import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Store, type StoreChange } from "./index.js";

let dir: string;
let store: Store;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "factory-store-change-"));
  store = Store.open(join(dir, "state.db"));
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("Store.onChange", () => {
  it("does not report a step update whose patch sets nothing", () => {
    const project = store.upsertProject({ mainPath: "/p/e", slug: "e" });
    const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "queued", factoryVersion: "v" });
    const step = store.createStep({ runId: run.id, role: "claim", state: "running" });
    const changes: StoreChange[] = [];
    store.onChange((c) => changes.push(c));
    store.updateStep(step.id, {});
    store.updateStep(step.id, { state: undefined });
    expect(changes).toEqual([]);
  });

  it("reports run, step and event writes with their run, project and task", () => {
    const project = store.upsertProject({ mainPath: "/p/c", slug: "c" });
    const changes: StoreChange[] = [];
    const off = store.onChange((c) => changes.push(c));
    const run = store.createRun({ projectId: project.id, taskId: "TASK-9", state: "queued", factoryVersion: "v" });
    store.updateRun(run.id, { state: "claimed" });
    const step = store.createStep({ runId: run.id, role: "claim", state: "running" });
    store.updateStep(step.id, { state: "done" });
    store.recordSessionMetrics(step.id, { turns: 3 });
    const event = store.appendEvent({
      projectId: project.id,
      taskId: "TASK-9",
      kind: "run.stateChanged",
      payload: { runId: run.id },
    });
    const projectEvent = store.appendEvent({ projectId: project.id, kind: "project.thing" });
    const ctx = { runId: run.id, projectId: project.id, taskId: "TASK-9" };
    expect(changes).toEqual([
      { kind: "run", id: run.id, ...ctx },
      { kind: "run", id: run.id, ...ctx },
      { kind: "step", id: step.id, ...ctx },
      { kind: "step", id: step.id, ...ctx },
      { kind: "step", id: step.id, ...ctx },
      { kind: "event", id: event.id, ...ctx },
      { kind: "event", id: projectEvent.id, projectId: project.id },
    ]);
    off();
    store.updateRun(run.id, { state: "done" });
    expect(changes).toHaveLength(7);
  });

  it("delivers after the outermost commit and drops changes on rollback", () => {
    const project = store.upsertProject({ mainPath: "/p/d", slug: "d" });
    const seen: string[] = [];
    store.onChange((c) => seen.push(`${c.kind}:${c.id}`));
    store.transaction(() => {
      const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "queued", factoryVersion: "v" });
      store.transaction(() => store.updateRun(run.id, { state: "claimed" }));
      expect(seen).toEqual([]);
    });
    expect(seen).toHaveLength(2);
    expect(() =>
      store.transaction(() => {
        store.createRun({ projectId: project.id, taskId: "TASK-2", state: "queued", factoryVersion: "v" });
        throw new Error("boom");
      }),
    ).toThrow("boom");
    expect(seen).toHaveLength(2);
    expect(store.listRunsForTask(project.id, "TASK-2")).toEqual([]);
    store.createRun({ projectId: project.id, taskId: "TASK-3", state: "queued", factoryVersion: "v" });
    expect(seen).toHaveLength(3);
  });

  it("reports project changes only when warnings, errors or enabled state actually change", () => {
    const project = store.upsertProject({ mainPath: "/p/pc", slug: "pc" });
    const changes: StoreChange[] = [];
    store.onChange((c) => changes.push(c));
    const count = (): number => changes.filter((c) => c.kind === "project" && c.id === project.id).length;

    store.setProjectWarning(project.id, "k", "m");
    expect(count()).toBe(1);
    store.setProjectWarning(project.id, "k", "m");
    expect(count()).toBe(1);
    store.clearProjectWarning(project.id, "other");
    expect(count()).toBe(1);
    store.clearProjectWarning(project.id, "k");
    expect(count()).toBe(2);
    store.setProjectError(project.id, "boom");
    expect(count()).toBe(3);
    store.setProjectError(project.id, "boom");
    expect(count()).toBe(3);
    store.upsertProject({ mainPath: "/p/pc", slug: "pc" });
    expect(count()).toBe(3);
    store.upsertProject({ mainPath: "/p/pc", slug: "pc", enabled: false });
    expect(count()).toBe(4);
  });

  it("keeps the write and other listeners when a listener throws", () => {
    const project = store.upsertProject({ mainPath: "/p/e", slug: "e" });
    const seen: number[] = [];
    store.onChange(() => {
      throw new Error("listener failure");
    });
    store.onChange((c) => seen.push(c.id));
    const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "queued", factoryVersion: "v" });
    expect(seen).toEqual([run.id]);
    expect(store.getRun(run.id)?.state).toBe("queued");
  });
});
