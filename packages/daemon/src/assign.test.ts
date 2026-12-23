import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { BacklogAdapter, Project, WriteResult } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ASSIGN_ERROR_CODE, AssignError, createAssignToFactory } from "./assign.js";

const FACTORY_YML = `statusMap:
  ready: "Ready"
  active: "Doing"
  review: "Check"
  done: "Finished"
trigger:
  assignee: "@bot"
  status: ready
baseBranch: trunk
`;
const BACKLOG_YML = `project_name: "t"\nstatuses: ["Backlog", "Ready", "Doing", "Check", "Finished"]\n`;

let dir: string;
let project: Project;
let calls: string[];
let result: WriteResult;
let baseBranches: string[];

const fakeAdapter = {
  setAssignees: async (id: string, a: readonly string[]) => (calls.push(`assignees ${id} ${a.join(",")}`), result),
  setStatus: async (id: string, s: string) => (calls.push(`status ${id} ${s}`), result),
} as unknown as BacklogAdapter;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "assign-"));
  await mkdir(path.join(dir, "backlog"), { recursive: true });
  await writeFile(path.join(dir, "factory.yml"), FACTORY_YML);
  await writeFile(path.join(dir, "backlog", "config.yml"), BACKLOG_YML);
  project = { id: 1, mainPath: dir, slug: "p" } as Project;
  calls = [];
  baseBranches = [];
  result = { status: "applied" };
});
afterEach(() => rm(dir, { recursive: true, force: true }));

const assign = () =>
  createAssignToFactory((_p, base) => {
    baseBranches.push(base);
    return fakeAdapter;
  });

describe("createAssignToFactory", () => {
  it("writes the assignee from factory.yml (keeping others) before the ready status", async () => {
    const out = await assign()(project, { taskId: "T-1", status: "Backlog", assignees: ["@ann"] }, false);
    expect(calls).toEqual(["assignees T-1 @ann,@bot", "status T-1 Ready"]);
    expect(out).toEqual({ assignees: ["@ann", "@bot"], status: "Ready", held: false });
    expect(baseBranches).toEqual(["trunk"]);
  });
  it("skips the status write when the task is already ready", async () => {
    await assign()(project, { taskId: "T-1", status: "Ready", assignees: [] }, false);
    expect(calls).toEqual(["assignees T-1 @bot"]);
  });
  it("reports a held write with the branch main must return to", async () => {
    result = { status: "held", held: {} as never, branch: "other" };
    const out = await assign()(project, { taskId: "T-1", status: "Backlog", assignees: [] }, false);
    expect(out).toMatchObject({ held: true, branch: "trunk" });
  });
  it("reports the base branch, not the branch main is on, when held", async () => {
    result = { status: "held", held: {} as never, branch: "other" };
    const out = await assign()(project, { taskId: "T-1", status: "Backlog", assignees: [] }, false);
    expect(out.branch).toBe("trunk");
  });
  it("reports a distinct error when the status write fails after the assignee write", async () => {
    const failing = { ...fakeAdapter, setAssignees: fakeAdapter.setAssignees, setStatus: async () => { throw new Error("disk full"); } } as unknown as BacklogAdapter;
    await expect(
      createAssignToFactory(() => failing)(project, { taskId: "T-1", status: "Backlog", assignees: [] }, false),
    ).rejects.toMatchObject({ code: ASSIGN_ERROR_CODE.statusNotWritten });
    expect(calls).toEqual(["assignees T-1 @bot"]);
  });
  it("refuses without writing", async () => {
    const run = (status: string, assignees: string[], open: boolean) => assign()(project, { taskId: "T-1", status, assignees }, open);
    await expect(run("Finished", [], false)).rejects.toMatchObject({ code: ASSIGN_ERROR_CODE.done });
    await expect(run("Backlog", ["@bot"], false)).rejects.toMatchObject({ code: ASSIGN_ERROR_CODE.alreadyAssigned });
    await expect(run("Backlog", [], true)).rejects.toBeInstanceOf(AssignError);
    expect(calls).toEqual([]);
  });
  it("refuses when factory.yml cannot be loaded", async () => {
    await rm(path.join(dir, "factory.yml"));
    await expect(assign()(project, { taskId: "T-1", status: "Backlog", assignees: [] }, false)).rejects.toMatchObject({
      code: ASSIGN_ERROR_CODE.projectUnavailable,
    });
  });
});
