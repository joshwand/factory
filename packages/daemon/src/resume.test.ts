import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeInstanceAtomic } from "./instance.js";
import { RESUME_USAGE, ResumeCommandError, runResumeCommand } from "./resume.js";
import { makeTempHome, removeDir } from "./test-helpers.js";

const TOKEN = "tok";
let home: string;
let server: Server | undefined;
let seen: Array<{ method?: string; url?: string; headers: Record<string, unknown>; body: string }>;
let runs: Array<{ id: number; projectSlug: string; taskId: string; runNumber: number; state: string }>;
let resumeAnswer: { status: number; body: unknown };

async function listen(): Promise<number> {
  const created = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
      res.writeHead(req.method === "GET" ? 200 : resumeAnswer.status, { "content-type": "application/json" });
      res.end(JSON.stringify(req.method === "GET" ? { runs } : resumeAnswer.body));
    });
  });
  server = created;
  await new Promise<void>((resolve) => created.listen(0, "127.0.0.1", resolve));
  return (created.address() as AddressInfo).port;
}

const live = async () => true;

beforeEach(async () => {
  home = await makeTempHome();
  seen = [];
  runs = [
    { id: 3, projectSlug: "a", taskId: "TASK-5", runNumber: 1, state: "aborted" },
    { id: 9, projectSlug: "a", taskId: "TASK-5", runNumber: 2, state: "blocked" },
    { id: 10, projectSlug: "a", taskId: "TASK-6", runNumber: 1, state: "awaiting-human" },
  ];
  resumeAnswer = { status: 200, body: { run: { id: 9, state: "implement" }, resumes: [{ id: 1, role: "implement" }] } };
});

afterEach(async () => {
  const open = server;
  server = undefined;
  if (open) await new Promise<void>((resolve) => open.close(() => resolve()));
  await removeDir(home);
});

async function register(port: number): Promise<void> {
  await writeInstanceAtomic(home, { pid: process.pid, version: "t", startedAt: "now", port, token: TOKEN });
}

const messageOf = async (promise: Promise<unknown>): Promise<string> => {
  const err = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(err).toBeInstanceOf(ResumeCommandError);
  return (err as Error).message;
};

describe("runResumeCommand", () => {
  it("finds the task's only blocked run, posts the resume as the cli actor and says what happened", async () => {
    await register(await listen());
    const line = await runResumeCommand({ home, args: ["TASK-5"], isLive: live });
    expect(line).toBe("resumed TASK-5 run 2 (run id 9) from the implement step; it is now implement");
    const post = seen.at(-1)!;
    expect(post).toMatchObject({ method: "POST", url: "/api/runs/9/resume" });
    expect(post.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(post.body)).toEqual({ actor: "cli" });
  });

  it("sends the limits and names them in the confirmation", async () => {
    await register(await listen());
    const line = await runResumeCommand({ home, args: ["TASK-5"], turns: "200", minutes: "45.5", budget: "3", isLive: live });
    expect(JSON.parse(seen.at(-1)!.body)).toEqual({ actor: "cli", turns: 200, minutes: 45.5, budgetUsd: 3 });
    expect(line).toContain("with 200 turns, 45.5 minutes, +$3 run budget");
  });

  it("addresses a run by its number, whatever its state, and lets the server refuse it", async () => {
    await register(await listen());
    resumeAnswer = { status: 409, body: { error: { code: "not-blocked", message: "run 3 is aborted, not blocked" } } };
    expect(await messageOf(runResumeCommand({ home, args: ["TASK-5"], runNumber: "1", isLive: live }))).toBe("run 3 is aborted, not blocked");
    expect(seen.at(-1)!.url).toBe("/api/runs/3/resume");
  });

  it("explains when the task has no blocked run, no such run number, or several candidates", async () => {
    await register(await listen());
    expect(await messageOf(runResumeCommand({ home, args: ["TASK-6"], isLive: live }))).toBe("TASK-6 has no blocked run; its runs: run 1 (awaiting-human)");
    expect(await messageOf(runResumeCommand({ home, args: ["TASK-5"], runNumber: "7", isLive: live }))).toContain("TASK-5 has no run 7");
    expect(await messageOf(runResumeCommand({ home, args: ["TASK-99"], isLive: live }))).toBe("no run found for TASK-99");
    runs.push({ id: 12, projectSlug: "a", taskId: "TASK-5", runNumber: 3, state: "blocked" });
    expect(await messageOf(runResumeCommand({ home, args: ["TASK-5"], isLive: live }))).toContain("pass --run <run-number>");
    runs.push({ id: 13, projectSlug: "b", taskId: "TASK-5", runNumber: 2, state: "blocked" });
    expect(await messageOf(runResumeCommand({ home, args: ["TASK-5"], runNumber: "2", isLive: live }))).toContain("pass --project <slug>");
    expect(seen.every((s) => s.method === "GET")).toBe(true);
    await runResumeCommand({ home, args: ["TASK-5"], runNumber: "2", project: "b", isLive: live });
    expect(seen.at(-1)!.url).toBe("/api/runs/13/resume");
  });

  it("rejects a missing or malformed task id and bad flag values without calling factoryd", async () => {
    await register(await listen());
    expect(await messageOf(runResumeCommand({ home, args: [], isLive: live }))).toBe(RESUME_USAGE);
    expect(await messageOf(runResumeCommand({ home, args: ["nonsense"], isLive: live }))).toBe(RESUME_USAGE);
    expect(await messageOf(runResumeCommand({ home, args: ["TASK-5", "TASK-6"], isLive: live }))).toBe(RESUME_USAGE);
    for (const [field, value] of [
      ["turns", "0"],
      ["turns", "-3"],
      ["turns", "1.5"],
      ["turns", "abc"],
      ["minutes", "0"],
      ["minutes", "x"],
      ["budget", "-1"],
      ["budget", ""],
      ["runNumber", "0"],
    ] as const) {
      expect(await messageOf(runResumeCommand({ home, args: ["TASK-5"], [field]: value, isLive: live }))).toMatch(/^--\w+ must be/);
    }
    expect(seen).toEqual([]);
  });

  it("says so when factoryd is not running", async () => {
    expect(await messageOf(runResumeCommand({ home, args: ["TASK-5"], isLive: live }))).toContain("factoryd is not running");
  });
});
