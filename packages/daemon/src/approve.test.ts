import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { MergeStepOutput } from "@factory/core";
import { APPROVE_CONNECT_RETRY_WINDOW_MS, ApproveCommandError, DEFAULT_APPROVE_WAIT_TIMEOUT_MS, runApproveCommand } from "./approve.js";
import { CLI_ACTOR } from "./http/api-routes.js";
import { writeInstanceAtomic } from "./instance.js";
import { makeTempHome, removeDir } from "./test-helpers.js";

const TOKEN = "tok";
const RUN_ID = 7;

type Answer = { status: number; body: unknown };

let home: string;
let server: Server | undefined;
let seen: Array<{ method?: string; url?: string; headers: Record<string, unknown>; body: string }>;
/** Answers handed out in order; the last one repeats. */
let answers: Answer[];

async function listen(): Promise<number> {
  const created = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
    const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
    res.writeHead(answer.status, { "content-type": "application/json" });
    res.end(JSON.stringify(answer.body));
  });
  server = created;
  await new Promise<void>((resolve) => created.listen(0, "127.0.0.1", resolve));
  const port = (created.address() as AddressInfo).port;
  await writeInstanceAtomic(home, { pid: process.pid, version: "t", startedAt: "now", port, token: TOKEN });
  return port;
}

const live = async () => true;
const noSleep = async () => {};
const detail = (state: string, merge: MergeStepOutput | null = null, outcome: string | null = null): Answer => ({
  status: 200,
  body: { run: { id: RUN_ID, state, outcome }, merge },
});

const merged: MergeStepOutput = { status: "merged", mergeSha: "aaa111", closeSha: "bbb222", testsRan: false };

function run(extra: Partial<Parameters<typeof runApproveCommand>[0]> = {}) {
  return runApproveCommand({ home, args: [String(RUN_ID)], isLive: live, sleep: noSleep, ...extra });
}

beforeEach(async () => {
  home = await makeTempHome();
  seen = [];
  answers = [detail("merging")];
});

afterEach(async () => {
  const open = server;
  server = undefined;
  if (open) await new Promise<void>((resolve) => open.close(() => resolve()));
  await removeDir(home);
});

describe("runApproveCommand: target branch", () => {
  it("names the branch the code went to", async () => {
    answers = [detail("done", { ...merged, targetBranch: "feature/TASK-9" })];
    await listen();
    expect(await run()).toContain("merged into feature/TASK-9: merge commit aaa111");
  });
});

describe("runApproveCommand", () => {
  it("posts the approval, polls until the merge ends and prints both commits", async () => {
    answers = [detail("merging"), detail("merging"), detail("done", merged)];
    const port = await listen();
    const text = await run();
    expect(text).toContain("merge commit aaa111");
    expect(text).toContain("close commit bbb222");
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual([
      `POST /api/runs/${RUN_ID}/approve`,
      `GET /api/runs/${RUN_ID}`,
      `GET /api/runs/${RUN_ID}`,
    ]);
    expect(seen[0]!.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(seen[0]!.headers.origin).toBe(`http://127.0.0.1:${port}`);
  });

  it("prints the refusal reason, detail, conflicted files and test log, then fails", async () => {
    const refused: MergeStepOutput = {
      status: "refused",
      reason: "conflict",
      detail: "CONFLICT (content): merge conflict in a.txt",
      files: ["a.txt", "b.txt"],
      testLog: "merge-tests.log",
    };
    answers = [detail("merging"), detail("awaiting-human", refused)];
    await listen();
    const err = await run().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApproveCommandError);
    const message = (err as Error).message;
    expect(message).toContain("not merged: conflict");
    expect(message).toContain("CONFLICT (content): merge conflict in a.txt");
    expect(message).toContain("files:");
    expect(message).toContain("  a.txt");
    expect(message).toContain("  b.txt");
    expect(message).toContain("test log: merge-tests.log");
  });

  it("records the approve as made by the cli", async () => {
    answers = [detail("done", merged)];
    await listen();
    await run();
    expect(JSON.parse(seen[0]!.body)).toEqual({ actor: CLI_ACTOR });
  });

  it("waits longer by default than a merge can take", () => {
    expect(DEFAULT_APPROVE_WAIT_TIMEOUT_MS).toBe(2 * 60 * 60 * 1000);
  });

  it("prints the run outcome when the merge had close-out problems", async () => {
    const outcome = "merged aaa111; close-out incomplete: final summary: backlog write failed";
    answers = [detail("merging"), detail("done", { ...merged, closeOutProblems: ["final summary: backlog write failed"] }, outcome)];
    await listen();
    const text = await run();
    expect(text).toContain(outcome);
  });

  it("does not print the outcome for a clean merge", async () => {
    answers = [detail("merging"), detail("done", merged, "merged aaa111")];
    await listen();
    expect(await run()).not.toContain("outcome");
  });

  it("keeps polling through a connection error and reports the merge once factoryd answers again", async () => {
    answers = [detail("merging"), detail("done", merged)];
    const port = await listen();
    let calls = 0;
    const flaky: typeof fetch = async (input, init) => {
      calls += 1;
      if (calls === 2) throw new Error("connection refused");
      return fetch(input, init);
    };
    const text = await run({ fetchFn: flaky });
    expect(text).toContain("merge commit aaa111");
    expect(calls).toBe(3);
    expect(port).toBeGreaterThan(0);
  });

  it("fails after the retry window of connection errors while waiting", async () => {
    answers = [detail("merging")];
    await listen();
    let calls = 0;
    let clock = 0;
    const down: typeof fetch = async (input, init) => {
      calls += 1;
      if (calls === 1) return fetch(input, init);
      throw new Error("connection refused");
    };
    const err = await run({ fetchFn: down, now: () => clock, sleep: async (ms) => void (clock += ms), pollMs: 10_000 }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApproveCommandError);
    expect((err as Error).message).toContain("could not reach factoryd");
    expect(clock).toBeGreaterThanOrEqual(APPROVE_CONNECT_RETRY_WINDOW_MS);
    expect(clock).toBeLessThan(APPROVE_CONNECT_RETRY_WINDOW_MS + 20_000);
  });

  it("gives up when the run stays merging past the timeout", async () => {
    await listen();
    let clock = 0;
    const err = await run({ waitTimeoutMs: 5000, now: () => clock, sleep: async (ms) => void (clock += ms), pollMs: 2000 }).catch(
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ApproveCommandError);
    expect((err as Error).message).toMatch(/gave up waiting for run 7/);
  });

  it("approves the plan of an awaiting-plan run after the merge approval is refused, and says the run moves to implement", async () => {
    answers = [
      { status: 409, body: { error: { code: "not-awaiting-human", message: "run 7 is awaiting-plan, not awaiting-human" } } },
      detail("awaiting-plan"),
      detail("claimed"),
    ];
    await listen();
    const text = await run();
    expect(text).toBe("approved the plan of run 7; the run moves to implement");
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual([
      `POST /api/runs/${RUN_ID}/approve`,
      `GET /api/runs/${RUN_ID}`,
      `POST /api/runs/${RUN_ID}/approve-plan`,
    ]);
    expect(JSON.parse(seen[2]!.body)).toEqual({ actor: CLI_ACTOR });
  });

  it("keeps the merge refusal for a run in another state", async () => {
    answers = [
      { status: 409, body: { error: { code: "not-awaiting-human", message: "run 7 is blocked, not awaiting-human" } } },
      detail("blocked"),
    ];
    await listen();
    await expect(run()).rejects.toThrow("run 7 is blocked, not awaiting-human");
    expect(seen.map((s) => `${s.method} ${s.url}`)).toEqual([`POST /api/runs/${RUN_ID}/approve`, `GET /api/runs/${RUN_ID}`]);
  });

  it("returns right after the approval with --no-wait", async () => {
    await listen();
    const text = await run({ noWait: true });
    expect(text).toBe("approved run 7; it is merging");
    expect(seen).toHaveLength(1);
  });

  it("throws the server's message when the approval is refused", async () => {
    answers = [{ status: 409, body: { error: { code: "not-awaiting-human", message: "run 7 is done, not awaiting-human" } } }];
    await listen();
    await expect(run()).rejects.toThrow("run 7 is done, not awaiting-human");
  });

  it("fails when the run leaves merging without a merge result", async () => {
    answers = [detail("aborted")];
    await listen();
    await expect(run()).rejects.toThrow(/left merging in state aborted/);
  });

  it("explains when factoryd is not running", async () => {
    await expect(runApproveCommand({ home, args: ["7"] })).rejects.toThrow(/factoryd is not running/);
  });

  it("reports an unreachable server", async () => {
    await writeInstanceAtomic(home, { pid: process.pid, version: "t", startedAt: "now", port: 1, token: TOKEN });
    await expect(run()).rejects.toThrow(/could not reach factoryd/);
  });

  it("rejects a missing or malformed run id with usage", async () => {
    await expect(runApproveCommand({ home, args: [] })).rejects.toThrow(/usage/);
    await expect(runApproveCommand({ home, args: ["x"] })).rejects.toThrow(/usage/);
  });
});
