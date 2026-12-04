import { request as httpRequest } from "node:http";
import { readFile, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Store } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startFactoryd } from "../factoryd.js";
import { instanceFilePath, readInstance } from "../instance.js";
import { silentLogger } from "../logger.js";
import { OpenCommandError, runOpenCommand } from "../open.js";
import { makeTempHome, removeDir } from "../test-helpers.js";
import { SESSION_COOKIE_MAX_AGE_SECONDS, buildOpenUrl, sessionCookieName, tokenCookieName, generateToken, tokensMatch } from "./auth.js";
import { sessionSecretPath } from "./session-secret.js";
import { type FactoryHttpServer, startHttpServer } from "./server.js";

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: any;
}

function send(port: number, options: { method?: string; path: string; headers?: Record<string, string> }): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      {
        host: "127.0.0.1",
        port,
        method: options.method ?? "GET",
        path: options.path,
        headers: { host: `127.0.0.1:${port}`, ...options.headers },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          resolve({ status: res.statusCode!, headers: res.headers, body: text ? JSON.parse(text) : undefined });
        });
      },
    );
    req.on("error", reject);
    req.end();
  });
}

let home: string;
let store: Store;
let server: FactoryHttpServer;
let token: string;
let sessionSecret: string;
const NOW = Date.now() + 60_000;

beforeEach(async () => {
  home = await makeTempHome();
  store = Store.open(path.join(home, "state.db"));
  token = generateToken();
  sessionSecret = generateToken();
  server = await startHttpServer({ store, token, sessionSecret, home, port: 0, now: () => NOW, webDistDir: path.join(home, "no-dist") });
});

afterEach(async () => {
  await server.close();
  store.close();
  await removeDir(home);
});

function api(p: string, headers: Record<string, string> = {}): Promise<Reply> {
  return send(server.port, { path: p, headers: { authorization: `Bearer ${token}`, ...headers } });
}

describe("auth", () => {
  it("generates a 32-byte base64url token per call", () => {
    expect(Buffer.from(token, "base64url")).toHaveLength(32);
    expect(generateToken()).not.toBe(token);
  });

  it("compares tokens in constant time, whatever their length", () => {
    expect(tokensMatch(token, token)).toBe(true);
    expect(tokensMatch(token, `${token.slice(0, -1)}x`)).toBe(false);
    expect(tokensMatch(token, "short")).toBe(false);
    expect(tokensMatch(token, "")).toBe(false);
    expect(tokensMatch(token, undefined)).toBe(false);
  });

  it("sets the persistent session cookie from /?token= and redirects to /", async () => {
    const reply = await send(server.port, { path: `/?token=${encodeURIComponent(token)}` });
    expect(reply.status).toBe(303);
    expect(reply.headers.location).toBe("/");
    expect(SESSION_COOKIE_MAX_AGE_SECONDS).toBe(34_560_000);
    expect(reply.headers["set-cookie"]).toEqual([
      `${sessionCookieName(server.port)}=${sessionSecret}; Max-Age=${SESSION_COOKIE_MAX_AGE_SECONDS}; HttpOnly; SameSite=Strict; Path=/`,
    ]);
    const withCookie = await send(server.port, { path: "/api/projects", headers: { cookie: `a=b; ${sessionCookieName(server.port)}=${sessionSecret}` } });
    expect(withCookie.status).toBe(200);
  });

  it("still accepts the per-start token cookie", async () => {
    const withCookie = await send(server.port, { path: "/api/projects", headers: { cookie: `a=b; ${tokenCookieName(server.port)}=${token}` } });
    expect(withCookie.status).toBe(200);
  });

  it("rejects a wrong session cookie, the token in the session cookie, and a session cookie for another port", async () => {
    const wrong = await send(server.port, { path: "/api/projects", headers: { cookie: `${sessionCookieName(server.port)}=${generateToken()}` } });
    expect(wrong.status).toBe(401);
    const tokenAsSession = await send(server.port, { path: "/api/projects", headers: { cookie: `${sessionCookieName(server.port)}=${token}` } });
    expect(tokenAsSession.status).toBe(401);
    const secretAsToken = await send(server.port, { path: "/api/projects", headers: { cookie: `${tokenCookieName(server.port)}=${sessionSecret}` } });
    expect(secretAsToken.status).toBe(401);
    const secretAsBearer = await send(server.port, { path: "/api/projects", headers: { authorization: `Bearer ${sessionSecret}` } });
    expect(secretAsBearer.status).toBe(401);
    const otherPort = await send(server.port, { path: "/api/projects", headers: { cookie: `${sessionCookieName(server.port + 1)}=${sessionSecret}` } });
    expect(otherPort.status).toBe(401);
  });

  it("accepts a valid session cookie next to a stale token cookie, and a wrong bearer next to a valid cookie", async () => {
    const cookie = `${tokenCookieName(server.port)}=${generateToken()}; ${sessionCookieName(server.port)}=${sessionSecret}`;
    expect((await send(server.port, { path: "/api/projects", headers: { cookie } })).status).toBe(200);
    expect((await send(server.port, { path: "/api/projects", headers: { cookie, authorization: "Bearer nope" } })).status).toBe(200);
  });

  it("ignores a token cookie named for another port", async () => {
    const otherPort = server.port + 1;
    const reply = await send(server.port, { path: "/api/projects", headers: { cookie: `${tokenCookieName(otherPort)}=${token}` } });
    expect(reply.status).toBe(401);
  });

  it("rejects a wrong bootstrap token with 401 and no cookie", async () => {
    const reply = await send(server.port, { path: "/?token=nope" });
    expect(reply.status).toBe(401);
    expect(reply.headers["set-cookie"]).toBeUndefined();
  });

  it("answers / without a token with a 404 placeholder", async () => {
    const reply = await send(server.port, { path: "/" });
    expect(reply.status).toBe(404);
    expect(reply.body.error.code).toBe("no-web-app");
  });

  it("requires the token on /api routes", async () => {
    expect((await send(server.port, { path: "/api/projects" })).status).toBe(401);
    const wrongSameLength = `${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`;
    const wrong = await api("/api/projects", { authorization: `Bearer ${wrongSameLength}` });
    expect(wrong.status).toBe(401);
    expect(wrong.body).toEqual({ error: { code: "unauthorized", message: "missing or invalid token" } });
    expect((await send(server.port, { path: "/api/projects", headers: { cookie: `${tokenCookieName(server.port)}=bad` } })).status).toBe(401);
    expect((await api("/api/projects")).status).toBe(200);
    expect((await api("/api/nothing")).status).toBe(404);
  });
});

describe("Host and Origin checks", () => {
  it("accepts 127.0.0.1 and localhost with the bound port", async () => {
    expect((await api("/api/projects", { host: `localhost:${server.port}` })).status).toBe(200);
    expect((await api("/api/projects", { origin: `http://localhost:${server.port}` })).status).toBe(200);
    expect((await api("/api/projects", { origin: `http://127.0.0.1:${server.port}` })).status).toBe(200);
  });

  it.each([["evil.example"], ["127.0.0.1"], ["localhost:1"], [`evil.example:PORT`]])("rejects Host %s with 421", async (host) => {
    const reply = await api("/api/projects", { host: host.replace("PORT", String(server.port)) });
    expect(reply.status).toBe(421);
    expect((await send(server.port, { path: `/?token=${token}`, headers: { host: "evil.example" } })).status).toBe(421);
  });

  it("rejects a foreign Origin with 403, including on /", async () => {
    expect((await api("/api/projects", { origin: "http://evil.example" })).status).toBe(403);
    expect((await api("/api/projects", { origin: `https://127.0.0.1:${server.port}` })).status).toBe(403);
    const root = await send(server.port, { path: `/?token=${token}`, headers: { origin: "http://evil.example" } });
    expect(root.status).toBe(403);
    expect(root.headers["set-cookie"]).toBeUndefined();
  });

  it("rejects non-GET requests without Origin, and answers 405 for other methods with it", async () => {
    const auth = { authorization: `Bearer ${token}` };
    expect((await send(server.port, { method: "POST", path: "/api/projects", headers: auth })).status).toBe(403);
    const withOrigin = await send(server.port, {
      method: "POST",
      path: "/api/projects",
      headers: { ...auth, origin: `http://127.0.0.1:${server.port}` },
    });
    expect(withOrigin.status).toBe(405);
    expect(withOrigin.headers.allow).toBe("GET");
    expect((await send(server.port, { method: "HEAD", path: "/api/projects", headers: auth })).status).toBe(200);
  });
});

function seed() {
  const alpha = store.upsertProject({ mainPath: "/p/alpha", slug: "alpha" });
  const beta = store.upsertProject({ mainPath: "/p/beta", slug: "beta" });
  for (const project of [alpha, beta]) {
    store.upsertTaskSnapshot({
      projectId: project.id,
      taskId: "TASK-1",
      status: "To Do",
      assignees: ["factory"],
      title: `${project.slug} task one`,
      raw: { id: "TASK-1", title: `${project.slug} task one` },
    });
  }
  store.upsertTaskSnapshot({ projectId: beta.id, taskId: "TASK-2", status: "To Do", assignees: [], title: "beta two", raw: {} });
  store.setTaskHold(beta.id, "TASK-2", "unmet-dependencies", "waiting on TASK-1", { deps: ["TASK-1"] });
  store.setProjectWarning(beta.id, "main-off-base", "main checkout is on feature");
  const run = store.createRun({ projectId: alpha.id, taskId: "TASK-1", state: "implement", factoryVersion: "v" });
  const claim = store.createStep({ runId: run.id, role: "claim", state: "done" });
  store.recordSessionMetrics(claim.id, { costUsd: 0.25 });
  const impl = store.createStep({ runId: run.id, role: "implement", state: "running" });
  store.recordSessionMetrics(impl.id, { sessionId: "sess-1", model: "sonnet", turns: 4, inputTokens: 10, costUsd: 0.5, exitSubtype: "success" });
  store.addFinding({ runId: run.id, stepId: impl.id, severity: "minor", summary: "naming" });
  store.addDecision({ runId: run.id, kind: "send_back", comment: "again" });
  const done = store.createRun({ projectId: beta.id, taskId: "TASK-1", state: "done", factoryVersion: "v" });
  return { alpha, beta, run, done, impl };
}

describe("read routes", () => {
  it("lists projects with warnings and open run counts", async () => {
    const { alpha, beta } = seed();
    const reply = await api("/api/projects");
    expect(reply.status).toBe(200);
    expect(reply.body.projects).toEqual([
      expect.objectContaining({ id: alpha.id, slug: "alpha", mainPath: "/p/alpha", enabled: true, lastError: null, warnings: [], openRuns: { total: 1, byState: { implement: 1 } } }),
      expect.objectContaining({ id: beta.id, slug: "beta", openRuns: { total: 0, byState: {} }, warnings: [expect.objectContaining({ kind: "main-off-base" })] }),
    ]);
  });

  it("hides projects whose path is no longer in the global config", async () => {
    seed();
    const filtered = await startHttpServer({
      store, token, home, port: 0, now: () => NOW, webDistDir: path.join(home, "no-dist"),
      isProjectConfigured: (mainPath) => mainPath === "/p/alpha",
    });
    try {
      const get = (p: string) => send(filtered.port, { path: p, headers: { authorization: `Bearer ${token}` } });
      expect((await get("/api/projects")).body.projects.map((p: { slug: string }) => p.slug)).toEqual(["alpha"]);
      expect((await get("/api/projects/alpha/tasks")).status).toBe(200);
      expect((await get("/api/projects/beta/tasks")).status).toBe(404);
      expect((await get("/api/runs?project=beta")).status).toBe(404);
    } finally {
      await filtered.close();
    }
  });

  it("lists a project's tasks with hold and open run, keeping projects apart", async () => {
    const { run } = seed();
    const alpha = await api("/api/projects/alpha/tasks");
    expect(alpha.body.tasks).toHaveLength(1);
    expect(alpha.body.tasks[0]).toMatchObject({
      taskId: "TASK-1",
      title: "alpha task one",
      hold: null,
      openRun: { id: run.id, projectSlug: "alpha", state: "implement", currentStepRole: "implement", costUsd: 0.75 },
    });
    const beta = await api("/api/projects/beta/tasks");
    expect(beta.body.tasks.map((t: { taskId: string }) => t.taskId)).toEqual(["TASK-1", "TASK-2"]);
    expect(beta.body.tasks[0]).toMatchObject({ title: "beta task one", openRun: null, hold: null });
    expect(beta.body.tasks[1].hold).toMatchObject({ kind: "unmet-dependencies", details: { deps: ["TASK-1"] } });
    expect((await api("/api/projects/gamma/tasks")).status).toBe(404);
  });

  it("shows one task per project with its runs", async () => {
    const { run, done } = seed();
    const alpha = await api("/api/projects/alpha/tasks/TASK-1");
    expect(alpha.status).toBe(200);
    expect(alpha.body.task.raw).toEqual({ id: "TASK-1", title: "alpha task one" });
    expect(alpha.body.runs.map((r: { id: number }) => r.id)).toEqual([run.id]);
    const beta = await api("/api/projects/beta/tasks/TASK-1");
    expect(beta.body.runs).toEqual([expect.objectContaining({ id: done.id, state: "done", projectSlug: "beta" })]);
    expect((await api("/api/projects/beta/tasks/TASK-2")).body.hold.kind).toBe("unmet-dependencies");
    const missing = await api("/api/projects/alpha/tasks/TASK-2");
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe("not-found");
    expect((await api("/api/projects/gamma/tasks/TASK-1")).status).toBe(404);
    expect((await api("/api/projects/alpha/tasks/not%20a%20task")).status).toBe(400);
  });

  it("lists runs filtered by project and state", async () => {
    const { run, done } = seed();
    const all = await api("/api/runs");
    expect(all.body.runs.map((r: { id: number }) => r.id)).toEqual([done.id, run.id]);
    const open = all.body.runs[1];
    expect(open).toMatchObject({ projectSlug: "alpha", taskId: "TASK-1", state: "implement", currentStepRole: "implement", costUsd: 0.75 });
    expect(open.elapsedMs).toBe(NOW - run.createdAt);
    const beta = await api("/api/runs?project=beta");
    expect(beta.body.runs).toEqual([expect.objectContaining({ id: done.id, projectSlug: "beta", currentStepRole: null })]);
    expect((await api("/api/runs?state=implement")).body.runs.map((r: { id: number }) => r.id)).toEqual([run.id]);
    expect((await api("/api/runs?project=gamma")).status).toBe(404);
  });

  it("includes each step's credential source in the run detail", async () => {
    const { run, impl } = seed();
    store.recordSessionMetrics(impl.id, { authSource: "ANTHROPIC_API_KEY" });
    const reply = await api(`/api/runs/${run.id}`);
    expect(reply.body.steps[1]).toMatchObject({ id: impl.id, authSource: "ANTHROPIC_API_KEY" });
  });

  it("shows a run with steps, session metrics, findings and decisions", async () => {
    const { run, impl } = seed();
    const reply = await api(`/api/runs/${run.id}`);
    expect(reply.status).toBe(200);
    expect(reply.body.run).toMatchObject({ id: run.id, projectSlug: "alpha", costUsd: 0.75 });
    expect(reply.body.steps).toHaveLength(2);
    expect(reply.body.steps[1]).toMatchObject({ id: impl.id, sessionId: "sess-1", model: "sonnet", turns: 4, inputTokens: 10, costUsd: 0.5, exitSubtype: "success", error: null });
    expect(reply.body.steps[0].authSource).toBeNull();
    expect(reply.body.findings).toEqual([expect.objectContaining({ severity: "minor", summary: "naming" })]);
    expect(reply.body.decisions).toEqual([expect.objectContaining({ kind: "send_back", comment: "again" })]);
    expect((await api("/api/runs/9999")).status).toBe(404);
    expect((await api("/api/runs/abc")).status).toBe(400);
    expect((await api("/api/runs/0")).status).toBe(400);
  });
});

describe("factoryd integration", () => {
  it("records port and token in factoryd.json and closes the server on shutdown", async () => {
    const daemonHome = await makeTempHome();
    const daemon = await startFactoryd({ home: daemonHome, webPort: 0, version: "test", log: silentLogger });
    try {
      const info = await readInstance(daemonHome);
      expect(info).toMatchObject({ pid: process.pid, version: "test", port: daemon.http.port });
      expect(Buffer.from(info!.token!, "base64url")).toHaveLength(32);
      expect((await stat(instanceFilePath(daemonHome))).mode & 0o777).toBe(0o600);
      const reply = await send(daemon.http.port, { path: "/api/projects", headers: { authorization: `Bearer ${info!.token}` } });
      expect(reply.status).toBe(200);

      const written: string[] = [];
      const launch = vi.fn(async () => {});
      const url = await runOpenCommand({ home: daemonHome, print: true, write: (t) => written.push(t), launch, isLive: async () => true });
      expect(url).toBe(buildOpenUrl(daemon.http.port, info!.token!));
      expect(url.startsWith(`http://127.0.0.1:${daemon.http.port}/?token=`)).toBe(true);
      expect(written).toEqual([`${url}\n`]);
      expect(launch).not.toHaveBeenCalled();
      await runOpenCommand({ home: daemonHome, write: () => {}, launch, isLive: async () => true });
      expect(launch).toHaveBeenCalledWith(url);
    } finally {
      await daemon.shutdown();
      await removeDir(daemonHome);
    }
    await expect(send(daemon.http.port, { path: "/api/projects" })).rejects.toThrow();
  });

  it("keeps the session secret across starts so the session cookie survives a restart with a new token", async () => {
    const daemonHome = await makeTempHome();
    try {
      const first = await startFactoryd({ home: daemonHome, webPort: 0, version: "test", log: silentLogger });
      const firstToken = (await readInstance(daemonHome))!.token!;
      const firstPort = first.http.port;
      const bootstrap = await send(firstPort, { path: `/?token=${encodeURIComponent(firstToken)}` });
      const setCookie = (bootstrap.headers["set-cookie"] as string[])[0]!;
      const secret = setCookie.slice(setCookie.indexOf("=") + 1, setCookie.indexOf(";"));
      expect(secret).toBe((await readFile(sessionSecretPath(daemonHome), "utf8")).trim());
      expect((await stat(sessionSecretPath(daemonHome))).mode & 0o777).toBe(0o600);
      await first.shutdown();

      const second = await startFactoryd({ home: daemonHome, webPort: 0, version: "test", log: silentLogger });
      try {
        const secondToken = (await readInstance(daemonHome))!.token!;
        expect(secondToken).not.toBe(firstToken);
        const port = second.http.port;
        const sessionOk = await send(port, { path: "/api/projects", headers: { cookie: `${sessionCookieName(port)}=${secret}` } });
        expect(sessionOk.status).toBe(200);
        const oldToken = await send(port, { path: "/api/projects", headers: { authorization: `Bearer ${firstToken}` } });
        expect(oldToken.status).toBe(401);
        const wrong = await send(port, { path: "/api/projects", headers: { cookie: `${sessionCookieName(port)}=${generateToken()}` } });
        expect(wrong.status).toBe(401);
      } finally {
        await second.shutdown();
      }
    } finally {
      await removeDir(daemonHome);
    }
  });

  it("signs the browser out when the session secret file is deleted and factoryd restarts", async () => {
    const daemonHome = await makeTempHome();
    try {
      const first = await startFactoryd({ home: daemonHome, webPort: 0, version: "test", log: silentLogger });
      const oldSecret = (await readFile(sessionSecretPath(daemonHome), "utf8")).trim();
      await first.shutdown();
      await rm(sessionSecretPath(daemonHome));

      const second = await startFactoryd({ home: daemonHome, webPort: 0, version: "test", log: silentLogger });
      try {
        const port = second.http.port;
        const newSecret = (await readFile(sessionSecretPath(daemonHome), "utf8")).trim();
        expect(newSecret).not.toBe(oldSecret);
        const old = await send(port, { path: "/api/projects", headers: { cookie: `${sessionCookieName(port)}=${oldSecret}` } });
        expect(old.status).toBe(401);
        const fresh = await send(port, { path: "/api/projects", headers: { cookie: `${sessionCookieName(port)}=${newSecret}` } });
        expect(fresh.status).toBe(200);
      } finally {
        await second.shutdown();
      }
    } finally {
      await removeDir(daemonHome);
    }
  });

  it("factory open fails clearly when factoryd is not running or the file has no port", async () => {
    await expect(runOpenCommand({ home, print: true, write: () => {} })).rejects.toThrow(/not running/);
    const file = instanceFilePath(home);
    const { writeFile } = await import("node:fs/promises");
    await writeFile(file, JSON.stringify({ pid: process.pid, version: "old", startedAt: "2026-01-01T00:00:00Z" }));
    expect(await readInstance(home)).toEqual({ pid: process.pid, version: "old", startedAt: "2026-01-01T00:00:00Z" });
    await expect(runOpenCommand({ home, print: true, write: () => {} })).rejects.toThrow(/not a running factoryd/);
    await expect(runOpenCommand({ home, print: true, write: () => {}, isLive: async () => true })).rejects.toThrow(OpenCommandError);
    await expect(runOpenCommand({ home, print: true, write: () => {}, isLive: async () => true })).rejects.toThrow(/no port or token/);
    expect(JSON.parse(await readFile(file, "utf8")).version).toBe("old");
  });
});
