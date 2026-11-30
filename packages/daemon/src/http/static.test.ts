import { request as httpRequest } from "node:http";
import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { Store } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempHome, removeDir } from "../test-helpers.js";
import { generateToken } from "./auth.js";
import { type FactoryHttpServer, startHttpServer } from "./server.js";
import { defaultWebDistDir } from "./static.js";

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: string;
}

function send(port: number, p: string, method = "GET", headers: Record<string, string> = {}): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: "127.0.0.1", port, method, path: p, headers: { host: `127.0.0.1:${port}`, ...headers } }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, text: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    req.end();
  });
}

const INDEX_HTML = "<!doctype html><title>factory</title>";
let home: string;
let outside: string;
let dist: string;
let store: Store;
let server: FactoryHttpServer;
const token = generateToken();

beforeEach(async () => {
  home = await makeTempHome();
  outside = await makeTempHome();
  dist = path.join(home, "dist");
  await mkdir(path.join(dist, "assets"), { recursive: true });
  await writeFile(path.join(dist, "index.html"), INDEX_HTML);
  await writeFile(path.join(dist, "assets", "x.js"), "console.log(1)");
  await writeFile(path.join(dist, "assets", "x.css"), "a{}");
  await writeFile(path.join(outside, "secret.txt"), "secret");
  await symlink(path.join(outside, "secret.txt"), path.join(dist, "leak.txt"));
  await symlink(outside, path.join(dist, "linkdir"));
  store = Store.open(path.join(home, "state.db"));
  server = await startHttpServer({ store, token, home, port: 0, webDistDir: dist });
});

afterEach(async () => {
  await server.close();
  store.close();
  await removeDir(home);
  await removeDir(outside);
});

describe("web app serving", () => {
  it("serves index.html at / and for client-side routes without a token", async () => {
    for (const p of ["/", "/p/some-slug", "/runs", "/runs/12?x=1"]) {
      const reply = await send(server.port, p);
      expect(reply.status).toBe(200);
      expect(reply.text).toBe(INDEX_HTML);
      expect(reply.headers["content-type"]).toBe("text/html; charset=utf-8");
    }
  });

  it("serves real files with their content type and cache policy", async () => {
    const js = await send(server.port, "/assets/x.js");
    expect(js.text).toBe("console.log(1)");
    expect(js.headers["content-type"]).toBe("text/javascript; charset=utf-8");
    expect(js.headers["cache-control"]).toContain("immutable");
    expect((await send(server.port, "/assets/x.css")).headers["content-type"]).toBe("text/css; charset=utf-8");
    expect((await send(server.port, "/")).headers["cache-control"]).toBe("no-cache");
  });

  it("answers HEAD with headers and no body", async () => {
    const reply = await send(server.port, "/assets/x.js", "HEAD");
    expect(reply.status).toBe(200);
    expect(reply.headers["content-length"]).toBe("14");
    expect(reply.text).toBe("");
  });

  it("does not serve files outside dist, by traversal or symlink", async () => {
    for (const p of ["/%2e%2e/state.db", "/..%2fstate.db", "/assets/%2e%2e/%2e%2e/state.db", "/leak.txt", "/linkdir/secret.txt", "/a%00b"]) {
      const reply = await send(server.port, p);
      expect(reply.text, p).toBe(INDEX_HTML);
    }
  });

  it("falls back to index.html for a directory path and a malformed escape", async () => {
    expect((await send(server.port, "/assets")).text).toBe(INDEX_HTML);
    expect((await send(server.port, "/%E0%A4%A")).text).toBe(INDEX_HTML);
  });

  it("keeps the API behind the token and does not serve non-GET methods as pages", async () => {
    expect((await send(server.port, "/api/projects")).status).toBe(401);
    expect((await send(server.port, "/api/projects", "GET", { authorization: `Bearer ${token}` })).status).toBe(200);
    const post = await send(server.port, "/p/x", "POST", { origin: `http://127.0.0.1:${server.port}` });
    expect(post.status).toBe(404);
  });

  it("still applies the Host check to static files", async () => {
    const reply = await send(server.port, "/", "GET", { host: "evil.example" });
    expect(reply.status).toBeGreaterThanOrEqual(400);
    expect(reply.text).not.toBe(INDEX_HTML);
  });

  it("keeps the /?token= cookie redirect", async () => {
    const reply = await send(server.port, `/?token=${encodeURIComponent(token)}`);
    expect(reply.status).toBe(303);
    expect(reply.headers.location).toBe("/");
  });

  it("answers / with 404 no-web-app when dist has no index.html", async () => {
    const empty = await startHttpServer({ store, token, home, port: 0, webDistDir: path.join(home, "missing") });
    try {
      const reply = await send(empty.port, "/");
      expect(reply.status).toBe(404);
      expect(JSON.parse(reply.text).error.code).toBe("no-web-app");
    } finally {
      await empty.close();
    }
  });

  it("defaults to the web package's dist folder", () => {
    expect(defaultWebDistDir()).toBe(path.resolve(import.meta.dirname, "../../../web/dist"));
  });
});

describe("GET /api/projects statuses field", () => {
  it("reports statuses and the done status from the lookup, and none for disabled projects", async () => {
    store.upsertProject({ mainPath: "/p/on", slug: "on", enabled: true });
    store.upsertProject({ mainPath: "/p/off", slug: "off", enabled: false });
    const lookup = () => ({ statuses: ["Next Up", "Shipped"], doneStatus: "Shipped" });
    const withStatuses = await startHttpServer({ store, token, home, port: 0, webDistDir: dist, projectStatuses: lookup });
    try {
      const reply = await send(withStatuses.port, "/api/projects", "GET", { authorization: `Bearer ${token}` });
      const bySlug = Object.fromEntries(JSON.parse(reply.text).projects.map((p: any) => [p.slug, [p.statuses, p.doneStatus]]));
      expect(bySlug).toEqual({ on: [["Next Up", "Shipped"], "Shipped"], off: [[], null] });
    } finally {
      await withStatuses.close();
    }
  });
});

describe("GET /api/projects watcher field", () => {
  it("reports the injected watcher status, and not-watched for disabled projects", async () => {
    store.upsertProject({ mainPath: "/p/up", slug: "up", enabled: true });
    store.upsertProject({ mainPath: "/p/down", slug: "down", enabled: true });
    store.upsertProject({ mainPath: "/p/off", slug: "off", enabled: false });
    const statuses: Record<string, "running" | "down" | "not-watched"> = { "/p/up": "running", "/p/down": "down", "/p/off": "running" };
    const withStatus = await startHttpServer({ store, token, home, port: 0, webDistDir: dist, watcherStatus: (p) => statuses[p] ?? "not-watched" });
    try {
      const reply = await send(withStatus.port, "/api/projects", "GET", { authorization: `Bearer ${token}` });
      const bySlug = Object.fromEntries(JSON.parse(reply.text).projects.map((p: any) => [p.slug, p.watcher]));
      expect(bySlug).toEqual({ up: "running", down: "down", off: "not-watched" });
    } finally {
      await withStatus.close();
    }
  });

  it("defaults to not-watched when no status function is given", async () => {
    store.upsertProject({ mainPath: "/p/a", slug: "a", enabled: true });
    const reply = await send(server.port, "/api/projects", "GET", { authorization: `Bearer ${token}` });
    expect(JSON.parse(reply.text).projects[0].watcher).toBe("not-watched");
  });
});
