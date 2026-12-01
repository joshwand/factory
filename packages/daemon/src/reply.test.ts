import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeInstanceAtomic } from "./instance.js";
import { ReplyCommandError, runReplyCommand } from "./reply.js";
import { makeTempHome, removeDir } from "./test-helpers.js";

const TOKEN = "tok";
let home: string;
let server: Server | undefined;
let seen: Array<{ method?: string; url?: string; headers: Record<string, unknown>; body: string }>;
let answer: { status: number; body: unknown };

async function listen(): Promise<number> {
  const created = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
      res.writeHead(answer.status, { "content-type": "application/json" });
      res.end(JSON.stringify(answer.body));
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
  answer = { status: 200, body: {} };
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

describe("runReplyCommand", () => {
  it("joins the words, posts with token and Origin, and confirms", async () => {
    const port = await listen();
    await register(port);
    const line = await runReplyCommand({ home, args: ["7", "use", "sqlite"], isLive: live });
    expect(line).toBe("replied to run 7; the run resumes");
    expect(seen).toHaveLength(1);
    expect(seen[0]!.method).toBe("POST");
    expect(seen[0]!.url).toBe("/api/runs/7/reply");
    expect(seen[0]!.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(seen[0]!.headers.origin).toBe(`http://127.0.0.1:${port}`);
    expect(JSON.parse(seen[0]!.body)).toEqual({ text: "use sqlite" });
  });

  it("reads the text from stdin for a lone dash", async () => {
    await register(await listen());
    await runReplyCommand({ home, args: ["7", "-"], isLive: live, readStdin: async () => "line one\nline two" });
    expect(JSON.parse(seen[0]!.body)).toEqual({ text: "line one\nline two" });
  });

  it("throws the server's error message on a refusal", async () => {
    answer = { status: 409, body: { error: { code: "not-waiting", message: "run 7 is implement, not awaiting-human" } } };
    await register(await listen());
    await expect(runReplyCommand({ home, args: ["7", "hi"], isLive: live })).rejects.toThrow(
      "run 7 is implement, not awaiting-human",
    );
  });

  it("explains when factoryd is not running", async () => {
    await expect(runReplyCommand({ home, args: ["7", "hi"] })).rejects.toThrow(/factoryd is not running/);
  });

  it("reports an unreachable server", async () => {
    await register(1);
    await expect(runReplyCommand({ home, args: ["7", "hi"], isLive: live })).rejects.toThrow(/could not reach factoryd/);
  });

  it("rejects missing arguments with usage", async () => {
    await expect(runReplyCommand({ home, args: ["7"] })).rejects.toBeInstanceOf(ReplyCommandError);
    await expect(runReplyCommand({ home, args: ["x", "hi"] })).rejects.toThrow(/usage/);
  });
});
