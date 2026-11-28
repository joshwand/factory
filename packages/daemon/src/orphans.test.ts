import path from "node:path";
import { Store } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanupOrphans } from "./orphans.js";
import { hasExited, killSpawned, makeTempHome, removeDir, spawnIdle, waitForExit } from "./test-helpers.js";

let home: string;
let store: Store;
beforeEach(async () => {
  home = await makeTempHome();
  store = Store.open(path.join(home, "state.db"));
});
afterEach(async () => {
  store.close();
  await killSpawned();
  await removeDir(home);
});

function stepWithPid(state: string, pid: number): number {
  const project = store.upsertProject({ mainPath: "/tmp/p", slug: "p" });
  const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "implementing", factoryVersion: "t" });
  const step = store.createStep({ runId: run.id, role: "implement", state });
  store.updateStep(step.id, { childPid: pid });
  return step.id;
}

describe("cleanupOrphans", () => {
  it("terminates a matching claude process and leaves a non-matching one alone", async () => {
    const fakeClaude = await spawnIdle("/x/node_modules/@anthropic-ai/claude-agent-sdk/claude", "--output-format", "stream-json");
    const bystander = await spawnIdle("/x/claude-agent-sdk/claude", "--print");
    stepWithPid("running", fakeClaude.pid as number);
    stepWithPid("interrupted", bystander.pid as number);
    const actions = await cleanupOrphans(store);
    expect(actions.map((a) => a.action).sort()).toEqual(["skipped-not-claude", "terminated"]);
    await waitForExit(fakeClaude);
    expect(fakeClaude.signalCode).toBe("SIGTERM");
    expect(hasExited(bystander)).toBe(false);
  });

  it("ignores finished steps and reports dead pids as gone", async () => {
    const alive = await spawnIdle("/x/claude-agent-sdk/claude", "--output-format", "stream-json");
    stepWithPid("done", alive.pid as number);
    const dead = await spawnIdle("x");
    dead.kill("SIGKILL");
    await waitForExit(dead);
    stepWithPid("running", dead.pid as number);
    const actions = await cleanupOrphans(store);
    expect(actions.map((a) => a.action)).toEqual(["gone"]);
    expect(hasExited(alive)).toBe(false);
  });
});
