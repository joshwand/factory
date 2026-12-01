import { mkdir, rm, writeFile } from "node:fs/promises";
import { request as httpRequest } from "node:http";
import path from "node:path";
import { ExecTimeoutError, Store } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempHome, removeDir } from "../test-helpers.js";
import type { TaskDetail } from "./api-routes.js";
import { generateToken } from "./auth.js";
import { type FactoryHttpServer, startHttpServer } from "./server.js";
import { createTranscriptFinder } from "./transcripts.js";

const GOOD_SESSION = "0b1c2d3e-aaaa-bbbb-cccc-1234567890ab";

let home: string;
let store: Store;
let server: FactoryHttpServer | undefined;
let token: string;

function get(port: number, p: string): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: "127.0.0.1", port, path: p, headers: { host: `127.0.0.1:${port}`, authorization: `Bearer ${token}` } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode!, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

beforeEach(async () => {
  home = await makeTempHome();
  store = Store.open(path.join(home, "state.db"));
  token = generateToken();
});

afterEach(async () => {
  await server?.close();
  server = undefined;
  store.close();
  await removeDir(home);
});

function seedTask() {
  const project = store.upsertProject({ mainPath: "/p/alpha", slug: "alpha" });
  store.upsertTaskSnapshot({ projectId: project.id, taskId: "TASK-1", status: "To Do", assignees: [], title: "one", raw: {} });
  return project;
}

describe("task detail", () => {
  const detail: TaskDetail = {
    description: "Do the thing",
    acceptanceCriteria: [{ index: 1, text: "works", checked: true }],
    definitionOfDone: [{ index: 1, text: "tested", checked: false }],
    references: ["docs/a.md"],
  };

  it("adds the detail from the injected reader", async () => {
    seedTask();
    const readTaskDetail = vi.fn(async () => detail);
    server = await startHttpServer({ store, token, home, port: 0, webDistDir: path.join(home, "no-dist"), readTaskDetail });
    const reply = await get(server.port, "/api/projects/alpha/tasks/TASK-1");
    expect(reply.status).toBe(200);
    expect(reply.body.detail).toEqual(detail);
    expect(reply.body.detailError).toBeNull();
    expect(readTaskDetail).toHaveBeenCalledWith(expect.objectContaining({ slug: "alpha" }), "TASK-1");
  });

  it("answers 200 with detail null and a path-free message when the reader throws", async () => {
    seedTask();
    const readTaskDetail = async (): Promise<TaskDetail> => {
      throw new Error("backlog failed in /p/alpha: boom");
    };
    server = await startHttpServer({ store, token, home, port: 0, webDistDir: path.join(home, "no-dist"), readTaskDetail });
    const reply = await get(server.port, "/api/projects/alpha/tasks/TASK-1");
    expect(reply.status).toBe(200);
    expect(reply.body.task.taskId).toBe("TASK-1");
    expect(reply.body.detail).toBeNull();
    expect(reply.body.detailError).toBe("backlog failed in <project>: boom");
  });

  it("reports an unloadable project through the default reader without leaking its path", async () => {
    seedTask();
    server = await startHttpServer({ store, token, home, port: 0, webDistDir: path.join(home, "no-dist") });
    const reply = await get(server.port, "/api/projects/alpha/tasks/TASK-1");
    expect(reply.status).toBe(200);
    expect(reply.body.detail).toBeNull();
    expect(reply.body.detailError).toEqual(expect.any(String));
    expect(reply.body.detailError).not.toContain("/p/alpha");
  });
});

describe("step transcript path", () => {
  function seedRun() {
    const project = seedTask();
    const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "implement", factoryVersion: "v" });
    const withFile = store.createStep({ runId: run.id, role: "implement", state: "done" });
    store.recordSessionMetrics(withFile.id, { sessionId: GOOD_SESSION });
    const missing = store.createStep({ runId: run.id, role: "review", state: "done" });
    store.recordSessionMetrics(missing.id, { sessionId: "ffffffff-0000-0000-0000-000000000000" });
    const none = store.createStep({ runId: run.id, role: "claim", state: "done" });
    return { run, withFile, missing, none };
  }

  it("finds the transcript in any project folder, and gives null for missing files and sessions", async () => {
    const projects = path.join(home, "claude-projects");
    await mkdir(path.join(projects, "-Users-me-proj"), { recursive: true });
    const file = path.join(projects, "-Users-me-proj", `${GOOD_SESSION}.jsonl`);
    await writeFile(file, "{}\n");
    const { run } = seedRun();
    server = await startHttpServer({ store, token, home, port: 0, webDistDir: path.join(home, "no-dist"), claudeProjectsDir: projects });
    const reply = await get(server.port, `/api/runs/${run.id}`);
    expect(reply.status).toBe(200);
    expect(reply.body.steps.map((s: { transcriptPath: string | null }) => s.transcriptPath)).toEqual([file, null, null]);
  });

  it("ignores a directory named like a transcript", async () => {
    const projects = path.join(home, "claude-projects");
    await mkdir(path.join(projects, "p", `${GOOD_SESSION}.jsonl`), { recursive: true });
    expect(await createTranscriptFinder(projects)(GOOD_SESSION)).toBeNull();
  });

  it("returns null without touching the filesystem for ids with slashes or dots", async () => {
    const projects = path.join(home, "claude-projects");
    await mkdir(path.join(projects, "p"), { recursive: true });
    await writeFile(path.join(home, "secret.jsonl"), "{}\n");
    const find = createTranscriptFinder(projects);
    for (const id of ["../../secret", "a/b", "..", "a..b", "x.jsonl", "", "a\\b"]) {
      expect(await find(id)).toBeNull();
    }
    expect(await find(null)).toBeNull();
    // a projects dir that does not exist gives null rather than an error
    expect(await createTranscriptFinder(path.join(home, "nope"))(GOOD_SESSION)).toBeNull();
  });

  it("caches found paths, re-checking that the file still exists", async () => {
    const projects = path.join(home, "claude-projects");
    await mkdir(path.join(projects, "p"), { recursive: true });
    const file = path.join(projects, "p", `${GOOD_SESSION}.jsonl`);
    await writeFile(file, "{}\n");
    const find = createTranscriptFinder(projects);
    expect(await find(GOOD_SESSION)).toBe(file);
    // the same file in a folder that sorts first is not looked at once the path is cached
    await mkdir(path.join(projects, "a"), { recursive: true });
    await writeFile(path.join(projects, "a", `${GOOD_SESSION}.jsonl`), "{}\n");
    expect(await find(GOOD_SESSION)).toBe(file);
    // a vanished file drops the cached path and the search runs again
    await rm(file);
    expect(await find(GOOD_SESSION)).toBe(path.join(projects, "a", `${GOOD_SESSION}.jsonl`));
  });

  it("caches misses until the TTL passes", async () => {
    const projects = path.join(home, "claude-projects");
    await mkdir(path.join(projects, "p"), { recursive: true });
    let clock = 1_000;
    const find = createTranscriptFinder(projects, { now: () => clock, missTtlMs: 30_000 });
    expect(await find(GOOD_SESSION)).toBeNull();
    const file = path.join(projects, "p", `${GOOD_SESSION}.jsonl`);
    await writeFile(file, "{}\n");
    clock += 29_999;
    expect(await find(GOOD_SESSION)).toBeNull();
    clock += 1;
    expect(await find(GOOD_SESSION)).toBe(file);
  });

  it("answers the task route with a timeout message when the Backlog CLI hangs", async () => {
    const { createTaskDetailReader } = await import("./api-routes.js");
    const project = { mainPath: "/some/project" } as never;
    const exec = (_f: string, args: readonly string[], opts?: { timeoutMs?: number }) =>
      new Promise<never>((_resolve, reject) => {
        if (args[0] === "-C") return;
        setTimeout(() => reject(new ExecTimeoutError(opts?.timeoutMs ?? 0)), opts?.timeoutMs ?? 1_000_000);
      });
    const read = createTaskDetailReader(async () => "main", { exec: exec as never, timeoutMs: 50 });
    await expect(read(project, "TASK-1")).rejects.toThrow("task detail timed out");
  });
});
