import { type Server, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { writeInstanceAtomic } from "./instance.js";
import { ResolveConflictsCommandError, runResolveConflictsCommand } from "./resolve-conflicts.js";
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
  const port = (created.address() as AddressInfo).port;
  await writeInstanceAtomic(home, { pid: process.pid, version: "t", startedAt: "now", port, token: TOKEN });
  return port;
}

const live = async () => true;

beforeEach(async () => {
  home = await makeTempHome();
  seen = [];
  answer = { status: 200, body: { conflictResolution: { round: 3, outcome: "fix" } } };
});

afterEach(async () => {
  const open = server;
  server = undefined;
  if (open) await new Promise<void>((resolve) => open.close(() => resolve()));
  await removeDir(home);
});

describe("runResolveConflictsCommand", () => {
  it("posts the cli actor with no text when there is no comment, and prints the round", async () => {
    const port = await listen();
    const line = await runResolveConflictsCommand({ home, args: ["7"], isLive: live });
    expect(line).toBe("started a merge conflict fix round for run 7 (round 3); the run resumes");
    expect(seen[0]!.method).toBe("POST");
    expect(seen[0]!.url).toBe("/api/runs/7/resolve-conflicts");
    expect(seen[0]!.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(seen[0]!.headers.origin).toBe(`http://127.0.0.1:${port}`);
    expect(JSON.parse(seen[0]!.body)).toEqual({ actor: "cli" });
  });

  it("joins comment words, and reads the comment from stdin for a lone dash", async () => {
    await listen();
    await runResolveConflictsCommand({ home, args: ["7", "keep", "both"], isLive: live });
    await runResolveConflictsCommand({ home, args: ["7", "-"], readStdin: async () => "from stdin\n", isLive: live });
    expect(seen.map((s) => JSON.parse(s.body))).toEqual([
      { actor: "cli", text: "keep both" },
      { actor: "cli", text: "from stdin" },
    ]);
  });

  it("says verify when the merge was clean", async () => {
    await listen();
    answer = { status: 200, body: { conflictResolution: { round: 4, outcome: "verify" } } };
    expect(await runResolveConflictsCommand({ home, args: ["7"], isLive: live })).toBe("started a verify round for run 7 (round 4); the run resumes");
  });

  it.each([[[]], [["abc"]], [["0"]]])("rejects arguments %j with the usage", async (args) => {
    await expect(runResolveConflictsCommand({ home, args })).rejects.toThrow(/usage: factory resolve-conflicts/);
  });

  it("prints the API's error and fails on a non-2xx answer", async () => {
    await listen();
    answer = { status: 409, body: { error: { code: "not-conflicted", message: "run 7 is not waiting after a merge refused for a conflict" } } };
    const error = await runResolveConflictsCommand({ home, args: ["7"], isLive: live }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ResolveConflictsCommandError);
    expect((error as Error).message).toContain("run 7 is not waiting after a merge refused for a conflict");
  });
});
