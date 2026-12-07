import { existsSync } from "node:fs";
import path from "node:path";
import { Store } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startFactoryd } from "./factoryd.js";
import { instanceFilePath } from "./instance.js";
import { silentLogger } from "./logger.js";
import { ShutdownRegistry, markRunningStepsInterrupted } from "./shutdown.js";
import { InstanceAlreadyRunningError } from "./instance.js";
import { killDetached, makeTempHome, removeDir, startFixture } from "./test-helpers.js";

let home: string;
beforeEach(async () => {
  home = await makeTempHome();
});
afterEach(async () => {
  await removeDir(home);
});

function seedRunningStep(store: Store, state: string): number {
  const project = store.upsertProject({ mainPath: "/tmp/p", slug: "p" });
  const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "implementing", factoryVersion: "t" });
  return store.createStep({ runId: run.id, role: "implement", state, startedAt: 1 }).id;
}

describe("ShutdownRegistry", () => {
  it("runs callbacks, survives a throwing one and unregisters", async () => {
    const registry = new ShutdownRegistry();
    const ok = vi.fn();
    const removed = vi.fn();
    registry.register("bad", () => {
      throw new Error("boom");
    });
    registry.register("ok", ok);
    registry.register("removed", removed)();
    await registry.runAll(1000, silentLogger);
    expect(ok).toHaveBeenCalledOnce();
    expect(removed).not.toHaveBeenCalled();
  });

  it("stops waiting for a callback that never finishes", async () => {
    const registry = new ShutdownRegistry();
    registry.register("hang", () => new Promise<void>(() => {}));
    const started = Date.now();
    await registry.runAll(100, silentLogger);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe("markRunningStepsInterrupted", () => {
  it("marks only running steps and keeps child pid", () => {
    const store = Store.open(path.join(home, "state.db"));
    const running = seedRunningStep(store, "running");
    store.updateStep(running, { childPid: 4242 });
    const done = store.createStep({ runId: store.getStep(running)?.runId as number, role: "review", state: "done" });
    expect(markRunningStepsInterrupted(store)).toBe(1);
    expect(store.getStep(running)).toMatchObject({ state: "interrupted", childPid: 4242 });
    expect(store.getStep(done.id)?.state).toBe("done");
    store.close();
  });
});

describe("factoryd shutdown", () => {
  it("interrupts running steps, calls callbacks and removes factoryd.json", async () => {
    const daemon = await startFactoryd({ home, webPort: 0, version: "test", log: silentLogger });
    expect(existsSync(instanceFilePath(home))).toBe(true);
    const stepId = seedRunningStep(daemon.store, "running");
    const callback = vi.fn();
    daemon.registry.register("test", callback);
    await daemon.shutdown();
    expect(callback).toHaveBeenCalledOnce();
    expect(existsSync(instanceFilePath(home))).toBe(false);
    const store = Store.open(path.join(home, "state.db"));
    expect(store.getStep(stepId)?.state).toBe("interrupted");
    store.close();
  });
});

describe("factoryd startup repair", () => {
  const stateDb = () => path.join(home, "state.db");

  /** Creates state.db with a finished run whose step is still marked running, as a killed factoryd leaves it. */
  function seedDeadDaemonStep(): number {
    const store = Store.open(stateDb());
    const project = store.upsertProject({ mainPath: "/tmp/p", slug: "p" });
    const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "awaiting-human", factoryVersion: "t" });
    const id = store.createStep({ runId: run.id, role: "implement", state: "running", startedAt: 1 }).id;
    store.close();
    return id;
  }

  it("marks a step left running by a dead factoryd as interrupted before the engine starts", async () => {
    const stepId = seedDeadDaemonStep();
    const runner = { run: vi.fn() };
    const daemon = await startFactoryd({ home, webPort: 0, version: "test", log: silentLogger, runner });
    try {
      expect(daemon.store.getStep(stepId)?.state).toBe("interrupted");
      expect(daemon.store.listStepsInState("running")).toEqual([]);
      expect(daemon.store.listRuns().find((r) => r.taskId === "TASK-1")?.state).toBe("awaiting-human");
    } finally {
      await daemon.shutdown();
    }
  });

  it("leaves running steps alone when another live factoryd owns the home", async () => {
    await startFixture(home, "v1");
    const stepId = seedDeadDaemonStep();
    await expect(startFactoryd({ home, webPort: 0, version: "test", log: silentLogger })).rejects.toBeInstanceOf(InstanceAlreadyRunningError);
    const store = Store.open(stateDb());
    expect(store.getStep(stepId)?.state).toBe("running");
    store.close();
  });
});

afterEach(() => {
  killDetached();
});
