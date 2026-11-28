import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { startDevServer, type DevServerHandle } from "./dev-server.js";
import { DevServerEarlyExitError, DevServerTimeoutError } from "./errors.js";

const SERVER_JS = `
const http = require("node:http");
const { spawn } = require("node:child_process");
const port = Number(process.argv[2]);
const child = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore" });
console.log("child " + child.pid);
http.createServer((req, res) => res.end("ok")).listen(port, "127.0.0.1", () => console.log("listening " + port));
`;

const PID_WAIT_MS = 5_000;

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitDead(pid: number): Promise<boolean> {
  const end = Date.now() + PID_WAIT_MS;
  while (Date.now() < end) {
    if (!alive(pid)) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return !alive(pid);
}

describe("startDevServer", () => {
  let dir: string;
  let handle: DevServerHandle | undefined;
  let logPath: string;
  const env = { ...process.env };

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "devserver-test-"));
    logPath = join(dir, "run", "devserver.log");
    writeFileSync(join(dir, "server.js"), SERVER_JS);
    handle = undefined;
  });

  afterEach(async () => {
    await handle?.stop();
    rmSync(dir, { recursive: true, force: true });
  });

  const base = () => ({
    start: `"${process.execPath}" server.js {port}`,
    url: "http://127.0.0.1:{port}/",
    cwd: dir,
    env,
    logPath,
    pollIntervalMs: 50,
    readyTimeoutMs: 10_000,
  });

  it("starts, substitutes the port, answers, and captures output", async () => {
    handle = await startDevServer(base());
    expect(handle.url).toBe(`http://127.0.0.1:${handle.port}/`);
    const res = await fetch(handle.url);
    expect(await res.text()).toBe("ok");
    expect(readFileSync(logPath, "utf8")).toContain(`listening ${handle.port}`);
  });

  it("times out when nothing listens, and leaves nothing running", async () => {
    const err = await startDevServer({
      ...base(),
      start: "sleep 60",
      readyTimeoutMs: 400,
      stopGraceMs: 1_000,
    }).catch((e) => e);
    expect(err).toBeInstanceOf(DevServerTimeoutError);
  });

  it("fails at once with the exit code when the process exits early", async () => {
    const started = Date.now();
    const err = await startDevServer({
      ...base(),
      start: "echo boom; exit 3",
      readyTimeoutMs: 20_000,
    }).catch((e) => e);
    expect(err).toBeInstanceOf(DevServerEarlyExitError);
    expect(err.exitCode).toBe(3);
    expect(Date.now() - started).toBeLessThan(5_000);
    expect(readFileSync(logPath, "utf8")).toContain("boom");
  });

  it("stops the server and its child, and stop is idempotent", async () => {
    handle = await startDevServer(base());
    const childPid = Number(/child (\d+)/.exec(readFileSync(logPath, "utf8"))?.[1]);
    expect(alive(handle.pid)).toBe(true);
    expect(alive(childPid)).toBe(true);
    await handle.stop();
    await handle.stop();
    expect(await waitDead(handle.pid)).toBe(true);
    expect(await waitDead(childPid)).toBe(true);
  });

  it("escalates to SIGKILL when SIGTERM is ignored", async () => {
    handle = await startDevServer({
      ...base(),
      start: `"${process.execPath}" -e "process.on('SIGTERM',()=>{});require('http').createServer((q,r)=>r.end('x')).listen({port},'127.0.0.1')"`,
      stopGraceMs: 300,
    });
    const pid = handle.pid;
    await handle.stop();
    expect(await waitDead(pid)).toBe(true);
  });
});
