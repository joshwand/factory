import { existsSync, mkdirSync, realpathSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Store } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FixtureError, assertScratchHome, exportFixture, loadFixture } from "./fixture.js";

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(path.join(tmpdir(), "fixture-test-"));
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const SLUG = "vf-demo";

/** A scratch home with a project, and optionally one run with a step, a question and an evidence file. */
function makeHome(name: string, withRun: boolean): { home: string; project: string } {
  const root = path.join(tmp, name);
  const home = path.join(root, "home");
  const project = path.join(root, "projects", SLUG);
  mkdirSync(home, { recursive: true });
  const store = Store.open(path.join(home, "state.db"));
  const p = store.upsertProject({ mainPath: project, slug: SLUG });
  if (withRun) {
    store.db.exec(`
      INSERT INTO runs (id, project_id, task_id, run_number, state, branch, worktree_path, factory_version, created_at, updated_at)
        VALUES (7, ${p.id}, 'TASK-1', 1, 'awaiting-human', 'factory/TASK-1', '${home}/worktrees/7', 'abc', 1000, 5000);
      INSERT INTO steps (id, run_id, ordinal, role, state, model, cost_usd, started_at, ended_at)
        VALUES (70, 7, 1, 'implement', 'done', 'claude-haiku-4-5', 0.25, 1000, 2000);
      INSERT INTO questions (run_id, step_id, question, asked_at) VALUES (7, 70, 'Which slogan?', 3000);
      INSERT INTO events (project_id, task_id, kind, payload, at) VALUES (${p.id}, 'TASK-1', 'x', '{"path":"${project}/a"}', 4000);
    `);
    const evidence = path.join(home, "runs", "7", "evidence");
    mkdirSync(evidence, { recursive: true });
    writeFileSync(path.join(evidence, "check.txt"), `ran in ${project}\n`);
  }
  store.close();
  return { home, project };
}

describe("assertScratchHome", () => {
  it("refuses the user's own factory home", () => {
    const fakeHome = path.join(tmp, "user");
    mkdirSync(path.join(fakeHome, ".factory"), { recursive: true });
    expect(() => assertScratchHome(path.join(fakeHome, ".factory"), fakeHome)).toThrow(FixtureError);
  });

  it("accepts another folder", () => {
    expect(() => assertScratchHome(path.join(tmp, "scratch"), path.join(tmp, "user"))).not.toThrow();
  });
});

describe("export and load", () => {
  it("replaces paths on export and fills them in for the target home", () => {
    const source = makeHome("source", true);
    const out = path.join(tmp, "fixture");
    const summary = exportFixture({ ...source, projectPath: source.project, outDir: out, homeDir: tmp });
    expect(summary.runs).toEqual([{ id: 7, taskId: "TASK-1", state: "awaiting-human", costUsd: 0.25, models: ["claude-haiku-4-5"] }]);
    const text = readFileSync(path.join(out, "rows.json"), "utf8");
    expect(text).not.toContain(tmp);
    expect(text).toContain("@FACTORY_HOME@/worktrees/7");

    const target = makeHome("target", false);
    const loaded = loadFixture({ home: target.home, projectPath: target.project, fixtureDir: out, homeDir: tmp });
    expect(loaded).toMatchObject({ runs: 1, evidenceFiles: 1, referenceTime: 5000 });
    const store = Store.open(path.join(target.home, "state.db"));
    const project = store.getProjectByPath(target.project)!;
    const run = store.listRuns()[0]!;
    expect(run).toMatchObject({ id: 7, projectId: project.id, state: "awaiting-human" });
    expect(run.worktreePath).toBe(`${target.home}/worktrees/7`);
    const event = store.db.prepare("SELECT payload, processed FROM events").get() as { payload: string; processed: number };
    expect(event.processed).toBe(1);
    expect(event.payload).toContain(`${target.project}/a`);
    store.close();
    expect(readFileSync(path.join(target.home, "runs", "7", "evidence", "check.txt"), "utf8")).toBe(`ran in ${target.project}\n`);
  });

  it("refuses to load into the user's own home", () => {
    const source = makeHome("source", true);
    const out = path.join(tmp, "fixture");
    exportFixture({ ...source, projectPath: source.project, outDir: out, homeDir: tmp });
    const userHome = path.join(tmp, ".factory");
    mkdirSync(userHome);
    expect(() => loadFixture({ home: userHome, projectPath: source.project, fixtureDir: out, homeDir: tmp })).toThrow(/own factory home/);
    expect(existsSync(path.join(userHome, "state.db"))).toBe(false);
  });

  it("refuses a store that already has runs", () => {
    const source = makeHome("source", true);
    const out = path.join(tmp, "fixture");
    exportFixture({ ...source, projectPath: source.project, outDir: out, homeDir: tmp });
    expect(() => loadFixture({ home: source.home, projectPath: source.project, fixtureDir: out, homeDir: tmp })).toThrow(/already has runs/);
  });

  it("replaces the real path of the project as well as the given one (macOS /tmp is /private/tmp)", () => {
    const source = makeHome("source", true);
    mkdirSync(source.project, { recursive: true });
    writeFileSync(path.join(source.home, "runs", "7", "evidence", "check.txt"), `cd ${realpathSync(source.project)}\n`);
    const out = path.join(tmp, "fixture");
    exportFixture({ ...source, projectPath: source.project, outDir: out, homeDir: tmp });
    expect(readFileSync(path.join(out, "evidence", "7", "check.txt"), "utf8")).toBe("cd @PROJECT@\n");
  });

  it("does not write a fixture that still holds a machine path", () => {
    const source = makeHome("source", true);
    const store = Store.open(path.join(source.home, "state.db"));
    store.db.exec("UPDATE steps SET error = '/Users/someone/secret' WHERE id = 70");
    store.close();
    const out = path.join(tmp, "fixture");
    expect(() => exportFixture({ ...source, projectPath: source.project, outDir: out, homeDir: tmp })).toThrow(/machine path/);
    expect(existsSync(path.join(out, "rows.json"))).toBe(false);
  });
});
