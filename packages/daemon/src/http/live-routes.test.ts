import { mkdir, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { type ClientRequest, request as httpRequest } from "node:http";
import path from "node:path";
import { Store, git } from "@factory/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeTempHome, removeDir } from "../test-helpers.js";
import { generateToken } from "./auth.js";
import { formatSseMessage } from "./events.js";
import { EVIDENCE_CSP, evidenceRoot, listEvidence, openEvidenceFile, trustedEvidenceRoot } from "./evidence.js";
import { type FactoryHttpServer, type HttpServerOptions, startHttpServer } from "./server.js";

interface RawReply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

function sendRaw(port: number, reqPath: string, headers: Record<string, string>, method = "GET"): Promise<RawReply> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(
      { host: "127.0.0.1", port, method, path: reqPath, headers: { host: `127.0.0.1:${port}`, ...headers } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => resolve({ status: res.statusCode!, headers: res.headers, body: Buffer.concat(chunks) }));
      },
    );
    req.on("error", reject);
    req.end();
  });
}

interface SseMessage {
  event?: string;
  id?: string;
  data?: any;
  comment?: string;
}

interface SseClient {
  status: Promise<number>;
  messages: SseMessage[];
  next(predicate: (m: SseMessage) => boolean): Promise<SseMessage>;
  close(): void;
  req: ClientRequest;
}

function parseBlock(block: string): SseMessage {
  const msg: SseMessage = {};
  for (const line of block.split("\n")) {
    if (line.startsWith(":")) msg.comment = line.slice(1).trim();
    else if (line.startsWith("event: ")) msg.event = line.slice("event: ".length);
    else if (line.startsWith("id: ")) msg.id = line.slice("id: ".length);
    else if (line.startsWith("data: ")) msg.data = JSON.parse(line.slice("data: ".length));
  }
  return msg;
}

function openSse(port: number, reqPath: string, headers: Record<string, string>): SseClient {
  const messages: SseMessage[] = [];
  const waiters: Array<{ predicate: (m: SseMessage) => boolean; resolve: (m: SseMessage) => void }> = [];
  let buffer = "";
  let resolveStatus!: (s: number) => void;
  const status = new Promise<number>((r) => (resolveStatus = r));
  const req = httpRequest(
    { host: "127.0.0.1", port, path: reqPath, headers: { host: `127.0.0.1:${port}`, ...headers } },
    (res) => {
      resolveStatus(res.statusCode!);
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        buffer += chunk;
        let cut = buffer.indexOf("\n\n");
        while (cut !== -1) {
          const msg = parseBlock(buffer.slice(0, cut));
          buffer = buffer.slice(cut + 2);
          messages.push(msg);
          for (const w of [...waiters]) {
            if (w.predicate(msg)) {
              waiters.splice(waiters.indexOf(w), 1);
              w.resolve(msg);
            }
          }
          cut = buffer.indexOf("\n\n");
        }
      });
    },
  );
  req.on("error", () => {});
  req.end();
  return {
    status,
    messages,
    req,
    next: (predicate) => {
      const found = messages.find(predicate);
      if (found) return Promise.resolve(found);
      return new Promise((resolve) => waiters.push({ predicate, resolve }));
    },
    close: () => req.destroy(),
  };
}

let home: string;
let store: Store;
let server: FactoryHttpServer;
let token: string;
let auth: Record<string, string>;
const clients: SseClient[] = [];
const extraDirs: string[] = [];

async function start(extra: Partial<HttpServerOptions> = {}): Promise<void> {
  server = await startHttpServer({ store, token, home, port: 0, ...extra });
}

beforeEach(async () => {
  home = await makeTempHome();
  store = Store.open(path.join(home, "state.db"));
  token = generateToken();
  auth = { authorization: `Bearer ${token}` };
});

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  store.close();
  await removeDir(home);
  for (const dir of extraDirs.splice(0)) await removeDir(dir);
});

const GIT_IDENTITY = ["-c", "user.name=factory-test", "-c", "user.email=factory-test@example.invalid"];

async function makeRepo(dir: string): Promise<void> {
  await mkdir(dir, { recursive: true });
  await git(dir, ["init", "-q", "-b", "main"]);
  await writeFile(path.join(dir, "a.txt"), "one\n");
  await git(dir, ["add", "."]);
  await git(dir, [...GIT_IDENTITY, "commit", "-q", "-m", "base"]);
  await git(dir, ["checkout", "-q", "-b", "factory/TASK-1-r1"]);
  await writeFile(path.join(dir, "a.txt"), "one\ntwo\n");
  await writeFile(path.join(dir, "b.txt"), "new\n");
  await git(dir, ["add", "."]);
  await git(dir, [...GIT_IDENTITY, "commit", "-q", "-m", "work"]);
  await git(dir, ["checkout", "-q", "main"]);
}

describe("GET /api/runs/:id/diff", () => {
  it("diffs the run branch against the merge base with the resolved base branch", async () => {
    const repo = path.join(home, "repo");
    await makeRepo(repo);
    const project = store.upsertProject({ mainPath: repo, slug: "alpha" });
    const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "review", factoryVersion: "v" });
    store.updateRun(run.id, { branch: "factory/TASK-1-r1" });
    const resolveBaseBranch = vi.fn(async () => "main");
    await start({ resolveBaseBranch });

    const reply = await sendRaw(server.port, `/api/runs/${run.id}/diff`, auth);
    expect(reply.status).toBe(200);
    const body = JSON.parse(reply.body.toString("utf8"));
    expect(resolveBaseBranch).toHaveBeenCalledWith(expect.objectContaining({ slug: "alpha" }));
    expect(body.mergeBase).toBe((await git(repo, ["rev-parse", "main"])).trim());
    expect(body.files).toEqual([
      { path: "a.txt", status: "M", added: 1, deleted: 0 },
      { path: "b.txt", status: "A", added: 1, deleted: 0 },
    ]);
    expect(body.unified).toContain("+two");
  });

  it("answers 409 branch-missing for a run without a branch or with a deleted branch, and 404 for an unknown run", async () => {
    const repo = path.join(home, "repo");
    await makeRepo(repo);
    const project = store.upsertProject({ mainPath: repo, slug: "alpha" });
    const noBranch = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "implement", factoryVersion: "v" });
    const gone = store.createRun({ projectId: project.id, taskId: "TASK-2", state: "done", factoryVersion: "v" });
    store.updateRun(gone.id, { branch: "factory/TASK-2-r1" });
    await start({ resolveBaseBranch: async () => "main" });

    for (const id of [noBranch.id, gone.id]) {
      const reply = await sendRaw(server.port, `/api/runs/${id}/diff`, auth);
      expect(reply.status).toBe(409);
      expect(JSON.parse(reply.body.toString("utf8")).error.code).toBe("branch-missing");
    }
    expect((await sendRaw(server.port, "/api/runs/999/diff", auth)).status).toBe(404);
  });

  it("diffs a merged run whose branch was deleted from its merge commit", async () => {
    const repo = path.join(home, "repo");
    await makeRepo(repo);
    const forkPoint = (await git(repo, ["rev-parse", "main"])).trim();
    await writeFile(path.join(repo, "c.txt"), "base moved\n");
    await git(repo, ["add", "."]);
    await git(repo, [...GIT_IDENTITY, "commit", "-q", "-m", "base moved"]);
    await git(repo, [...GIT_IDENTITY, "merge", "-q", "--no-ff", "-m", "Merge TASK-1", "factory/TASK-1-r1"]);
    const mergeSha = (await git(repo, ["rev-parse", "HEAD"])).trim();
    await git(repo, ["branch", "-q", "-D", "factory/TASK-1-r1"]);
    const project = store.upsertProject({ mainPath: repo, slug: "alpha" });
    const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "done", factoryVersion: "v" });
    store.updateRun(run.id, { branch: "factory/TASK-1-r1", baseSha: forkPoint });
    const step = store.createStep({ runId: run.id, role: "merge", state: "done" });
    store.saveStepOutput(step.id, { status: "merged", mergeSha, closeSha: null, testsRan: false });
    await start({ resolveBaseBranch: async () => "main" });

    const reply = await sendRaw(server.port, `/api/runs/${run.id}/diff`, auth);
    expect(reply.status).toBe(200);
    const body = JSON.parse(reply.body.toString("utf8"));
    expect(body.mergeBase).toBe(forkPoint);
    expect(body.files).toEqual([
      { path: "a.txt", status: "M", added: 1, deleted: 0 },
      { path: "b.txt", status: "A", added: 1, deleted: 0 },
    ]);
  });

  it("diffs a run against its feature branch, returns targetBranch, and still renders after the merged feature branch is deleted", async () => {
    const repo = path.join(home, "repo");
    await makeRepo(repo);
    const feature = "feature/TASK-9";
    // The feature branch holds a sibling's change; the run forks from it.
    await git(repo, ["checkout", "-q", "-b", feature, "main"]);
    await writeFile(path.join(repo, "sibling.txt"), "sibling\n");
    await git(repo, ["add", "."]);
    await git(repo, [...GIT_IDENTITY, "commit", "-q", "-m", "sibling"]);
    const forkPoint = (await git(repo, ["rev-parse", "HEAD"])).trim();
    await git(repo, ["checkout", "-q", "-b", "factory/TASK-9.1-r1"]);
    await writeFile(path.join(repo, "own.txt"), "own\n");
    await git(repo, ["add", "."]);
    await git(repo, [...GIT_IDENTITY, "commit", "-q", "-m", "own"]);
    await git(repo, ["checkout", "-q", feature]);
    const project = store.upsertProject({ mainPath: repo, slug: "alpha" });
    const run = store.createRun({ projectId: project.id, taskId: "TASK-9.1", state: "review", factoryVersion: "v" });
    store.updateRun(run.id, { branch: "factory/TASK-9.1-r1", targetBranch: feature });
    await git(repo, ["checkout", "-q", "main"]);
    await start({ resolveBaseBranch: async () => "main" });

    const live = JSON.parse((await sendRaw(server.port, `/api/runs/${run.id}`, auth)).body.toString("utf8"));
    expect(live.run.targetBranch).toBe(feature);
    const open = JSON.parse((await sendRaw(server.port, `/api/runs/${run.id}/diff`, auth)).body.toString("utf8"));
    expect(open.mergeBase).toBe(forkPoint);
    expect(open.files.map((f: { path: string }) => f.path)).toEqual(["own.txt"]);

    // Merge into the feature branch, then delete both branches.
    await git(repo, ["update-ref", `refs/heads/${feature}`, forkPoint]);
    await git(repo, ["checkout", "-q", "--detach", forkPoint]);
    await git(repo, [...GIT_IDENTITY, "merge", "-q", "--no-ff", "-m", "Merge TASK-9.1", "factory/TASK-9.1-r1"]);
    const mergeSha = (await git(repo, ["rev-parse", "HEAD"])).trim();
    await git(repo, ["checkout", "-q", "main"]);
    await git(repo, ["branch", "-q", "-D", "factory/TASK-9.1-r1", feature]);
    store.updateRun(run.id, { baseSha: forkPoint, state: "done" });
    const step = store.createStep({ runId: run.id, role: "merge", state: "done" });
    store.saveStepOutput(step.id, { status: "merged", mergeSha, targetBranch: feature, closeSha: null, testsRan: false });

    const merged = await sendRaw(server.port, `/api/runs/${run.id}/diff`, auth);
    expect(merged.status).toBe(200);
    expect(JSON.parse(merged.body.toString("utf8")).files.map((f: { path: string }) => f.path)).toEqual(["own.txt"]);
  });

  it("lists a parent's subtasks with status on the task and names the feature branch on its run", async () => {
    const project = store.upsertProject({ mainPath: path.join(home, "repo"), slug: "alpha" });
    const snap = (taskId: string, status: string, raw: unknown) => store.upsertTaskSnapshot({ projectId: project.id, taskId, status, assignees: [], title: `Title ${taskId}`, raw });
    snap("TASK-9", "To Do", { id: "TASK-9" });
    snap("TASK-9.1", "Done", { id: "TASK-9.1", parentTaskId: "TASK-9" });
    snap("TASK-8", "To Do", { id: "TASK-8" });
    const run = store.createRun({ projectId: project.id, taskId: "TASK-9", state: "review", factoryVersion: "v" });
    store.updateRun(run.id, { featureBranch: "feature/TASK-9" });
    await start({ resolveBaseBranch: async () => "main", readTaskDetail: async () => ({}) as never });
    const task = JSON.parse((await sendRaw(server.port, "/api/projects/alpha/tasks/TASK-9", auth)).body.toString("utf8"));
    expect(task.subtasks).toEqual([{ id: "TASK-9.1", title: "Title TASK-9.1", status: "Done" }]);
    expect(task.runs[0].featureBranch).toBe("feature/TASK-9");
  });

  it("answers 409 project-unavailable when the main checkout no longer exists", async () => {
    const project = store.upsertProject({ mainPath: path.join(home, "missing-repo"), slug: "gone" });
    const run = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "review", factoryVersion: "v" });
    store.updateRun(run.id, { branch: "factory/TASK-1-r1" });
    await start({ resolveBaseBranch: async () => "main" });

    const reply = await sendRaw(server.port, `/api/runs/${run.id}/diff`, auth);
    expect(reply.status).toBe(409);
    expect(JSON.parse(reply.body.toString("utf8")).error.code).toBe("project-unavailable");
  });
});

describe("evidence", () => {
  const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  let runId: number;
  let root: string;
  let outsideFile: string;

  beforeEach(async () => {
    const project = store.upsertProject({ mainPath: "/p/alpha", slug: "alpha" });
    runId = store.createRun({ projectId: project.id, taskId: "TASK-1", state: "review", factoryVersion: "v" }).id;
    root = evidenceRoot(home, runId);
    await mkdir(path.join(root, "artifacts"), { recursive: true });
    await writeFile(path.join(root, "evidence.md"), "# Evidence\n");
    await writeFile(path.join(root, "artifacts", "shot.png"), PNG_BYTES);
    await writeFile(path.join(root, "artifacts", "page.html"), "<script>alert(1)</script>");
    const outsideDir = await makeTempHome();
    extraDirs.push(outsideDir);
    outsideFile = path.join(outsideDir, "secret.txt");
    await writeFile(outsideFile, "secret");
    await symlink(outsideFile, path.join(root, "artifacts", "link.txt"));
    await symlink(outsideDir, path.join(root, "outdir"));
    await start();
  });

  it("lists regular files with relative paths, size and mtime, skipping symlinks", async () => {
    const reply = await sendRaw(server.port, `/api/runs/${runId}/evidence`, auth);
    expect(reply.status).toBe(200);
    const body = JSON.parse(reply.body.toString("utf8"));
    expect(body.files.map((f: { path: string }) => f.path)).toEqual(["artifacts/page.html", "artifacts/shot.png", "evidence.md"]);
    expect(body.rootRejected).toBeUndefined();
    expect(body.files[1].size).toBe(PNG_BYTES.length);
    expect(typeof body.files[1].mtime).toBe("number");
  });

  it("lists and serves nothing when the evidence folder is a symlink to somewhere else", async () => {
    const target = await makeTempHome();
    extraDirs.push(target);
    await writeFile(path.join(target, "secret.txt"), "secret");
    const other = store.createRun({ projectId: store.listProjects()[0]!.id, taskId: "TASK-3", state: "review", factoryVersion: "v" });
    const linked = evidenceRoot(home, other.id);
    await mkdir(path.dirname(linked), { recursive: true });
    await symlink(target, linked);

    const list = await sendRaw(server.port, `/api/runs/${other.id}/evidence`, auth);
    expect(JSON.parse(list.body.toString("utf8"))).toMatchObject({ files: [], rootRejected: true });
    expect((await sendRaw(server.port, `/api/runs/${other.id}/evidence/secret.txt`, auth)).status).toBe(404);
  });

  it("lists and serves nothing when the run folder above the evidence folder is a symlink", async () => {
    const target = await makeTempHome();
    extraDirs.push(target);
    await mkdir(path.join(target, "evidence"));
    await writeFile(path.join(target, "evidence", "secret.txt"), "secret");
    const other = store.createRun({ projectId: store.listProjects()[0]!.id, taskId: "TASK-4", state: "review", factoryVersion: "v" });
    await mkdir(path.dirname(path.dirname(evidenceRoot(home, other.id))), { recursive: true });
    await symlink(target, path.dirname(evidenceRoot(home, other.id)));

    const list = await sendRaw(server.port, `/api/runs/${other.id}/evidence`, auth);
    expect(JSON.parse(list.body.toString("utf8"))).toMatchObject({ files: [], rootRejected: true });
    expect((await sendRaw(server.port, `/api/runs/${other.id}/evidence/secret.txt`, auth)).status).toBe(404);
  });

  it("refuses a symlinked runs folder and says so in the listing", async () => {
    const moved = await makeTempHome();
    extraDirs.push(moved);
    await rename(path.join(home, "runs"), path.join(moved, "runs"));
    await symlink(path.join(moved, "runs"), path.join(home, "runs"));

    const list = await sendRaw(server.port, `/api/runs/${runId}/evidence`, auth);
    expect(JSON.parse(list.body.toString("utf8"))).toMatchObject({ files: [], rootRejected: true });
    expect((await sendRaw(server.port, `/api/runs/${runId}/evidence/evidence.md`, auth)).status).toBe(404);
  });

  it("serves evidence when the factory home is reached through a symlink", async () => {
    const aliasDir = await makeTempHome();
    extraDirs.push(aliasDir);
    const alias = path.join(aliasDir, "home-link");
    await symlink(home, alias);
    await server.close();
    await start({ home: alias });

    const list = await sendRaw(server.port, `/api/runs/${runId}/evidence`, auth);
    const body = JSON.parse(list.body.toString("utf8"));
    expect(body.rootRejected).toBeUndefined();
    expect(body.files.map((f: { path: string }) => f.path)).toContain("evidence.md");
    expect((await sendRaw(server.port, `/api/runs/${runId}/evidence/evidence.md`, auth)).status).toBe(200);
  });

  it("logs a warning naming the run when it refuses an evidence root, and not for a missing folder", async () => {
    const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    await server.close();
    await start({ log });
    const target = await makeTempHome();
    extraDirs.push(target);
    const other = store.createRun({ projectId: store.listProjects()[0]!.id, taskId: "TASK-5", state: "review", factoryVersion: "v" });
    await mkdir(path.dirname(evidenceRoot(home, other.id)), { recursive: true });
    await symlink(target, evidenceRoot(home, other.id));
    const missing = store.createRun({ projectId: store.listProjects()[0]!.id, taskId: "TASK-6", state: "review", factoryVersion: "v" });

    await sendRaw(server.port, `/api/runs/${missing.id}/evidence`, auth);
    expect(log.warn).not.toHaveBeenCalled();
    await sendRaw(server.port, `/api/runs/${other.id}/evidence`, auth);
    expect(log.warn).toHaveBeenCalledWith("evidence root refused", expect.objectContaining({ runId: other.id }));
  });

  it("logs a refused evidence root once per run and reason, however often it is requested", async () => {
    const log = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
    await server.close();
    await start({ log });
    const target = await makeTempHome();
    extraDirs.push(target);
    const first = store.createRun({ projectId: store.listProjects()[0]!.id, taskId: "TASK-7", state: "review", factoryVersion: "v" });
    const second = store.createRun({ projectId: store.listProjects()[0]!.id, taskId: "TASK-8", state: "review", factoryVersion: "v" });
    for (const run of [first, second]) {
      await mkdir(path.dirname(evidenceRoot(home, run.id)), { recursive: true });
      await symlink(target, evidenceRoot(home, run.id));
    }

    for (let i = 0; i < 3; i++) {
      await sendRaw(server.port, `/api/runs/${first.id}/evidence`, auth);
      await sendRaw(server.port, `/api/runs/${first.id}/evidence/secret.txt`, auth);
    }
    expect(log.warn).toHaveBeenCalledTimes(1);
    await sendRaw(server.port, `/api/runs/${second.id}/evidence`, auth);
    expect(log.warn).toHaveBeenCalledTimes(2);
  });

  it("returns the expected real path and refuses files outside it after the root is swapped for a symlink", async () => {
    const check = await trustedEvidenceRoot(home, runId);
    const realRoot = path.join(await realpath(home), "runs", String(runId), "evidence");
    expect(check).toEqual({ kind: "trusted", root: realRoot });

    const target = await makeTempHome();
    extraDirs.push(target);
    await writeFile(path.join(target, "evidence.md"), "secret");
    await rename(root, `${root}.moved`);
    await symlink(target, root);

    expect(await openEvidenceFile(realRoot, "evidence.md")).toBeUndefined();
    expect(await listEvidence(realRoot)).toBeUndefined();
    expect(await trustedEvidenceRoot(home, runId)).toEqual({ kind: "rejected" });
    await rm(root);
  });

  it("lists nothing for a run with no evidence folder and 404s an unknown run", async () => {
    const other = store.createRun({ projectId: store.listProjects()[0]!.id, taskId: "TASK-2", state: "implement", factoryVersion: "v" });
    const reply = await sendRaw(server.port, `/api/runs/${other.id}/evidence`, auth);
    expect(JSON.parse(reply.body.toString("utf8")).files).toEqual([]);
    expect((await sendRaw(server.port, `/api/runs/${other.id}/evidence/evidence.md`, auth)).status).toBe(404);
    expect((await sendRaw(server.port, "/api/runs/999/evidence", auth)).status).toBe(404);
  });

  it("serves a png and a markdown file with their content types and nosniff", async () => {
    const png = await sendRaw(server.port, `/api/runs/${runId}/evidence/artifacts/shot.png`, auth);
    expect(png.status).toBe(200);
    expect(png.headers["content-type"]).toBe("image/png");
    expect(png.headers["x-content-type-options"]).toBe("nosniff");
    expect(png.headers["content-security-policy"]).toBe(EVIDENCE_CSP);
    expect(png.body.equals(PNG_BYTES)).toBe(true);
    const md = await sendRaw(server.port, `/api/runs/${runId}/evidence/evidence.md`, auth);
    expect(md.headers["content-type"]).toBe("text/markdown; charset=utf-8");
    expect(md.body.toString("utf8")).toBe("# Evidence\n");
    const html = await sendRaw(server.port, `/api/runs/${runId}/evidence/artifacts/page.html`, auth);
    expect(html.headers["content-type"]).toBe("text/plain; charset=utf-8");
    const head = await sendRaw(server.port, `/api/runs/${runId}/evidence/evidence.md`, auth, "HEAD");
    expect(head.status).toBe(200);
    expect(head.headers["content-length"]).toBe(String("# Evidence\n".length));
    expect(head.body.length).toBe(0);
  });

  it("answers 404 for every path outside the evidence root, missing, or not a regular file", async () => {
    const attempts = [
      "../../../state.db",
      "%2e%2e%2f%2e%2e%2fstate.db",
      "artifacts%2f..%2f..%2f..%2fstate.db",
      "%252e%252e%252fstate.db",
      `${encodeURIComponent(path.join(home, "state.db"))}`,
      "..%5c..%5cstate.db",
      "evidence.md%00.png",
      "artifacts/link.txt",
      "outdir/secret.txt",
      "artifacts",
      "missing.md",
    ];
    for (const attempt of attempts) {
      const reply = await sendRaw(server.port, `/api/runs/${runId}/evidence/${attempt}`, auth);
      expect({ attempt, status: reply.status }).toEqual({ attempt, status: 404 });
      expect(reply.body.toString("utf8")).not.toContain("secret");
    }
  });

  it("rejects traversal in the containment check itself, independent of URL normalisation", async () => {
    const realRoot = (await trustedEvidenceRoot(home, runId)) as { kind: "trusted"; root: string };
    expect(realRoot.kind).toBe("trusted");
    for (const relative of ["../../state.db", "artifacts/../../state.db", path.join(home, "state.db"), "..\\state.db", "a\0b", "", "outdir/secret.txt", "artifacts/link.txt", "artifacts"]) {
      expect(await openEvidenceFile(realRoot.root, relative)).toBeUndefined();
    }
    const ok = await openEvidenceFile(realRoot.root, "artifacts/../evidence.md");
    expect(ok?.contentType).toBe("text/markdown; charset=utf-8");
    await ok?.handle.close();
  });
});

describe("GET /api/factoryd", () => {
  it("reports the version and no pending build by default, and requires the token", async () => {
    await start();
    expect((await sendRaw(server.port, "/api/factoryd", {})).status).toBe(401);
    const reply = await sendRaw(server.port, "/api/factoryd", auth);
    expect(JSON.parse(reply.body.toString())).toEqual({
      version: null,
      build: { pending: false, detectedAt: null, autoRestart: true, restarting: false, error: null },
    });
  });

  it("reports the build status and pushes a factoryd message to open streams", async () => {
    const build = { pending: true, detectedAt: 5, autoRestart: false, restarting: false, error: null };
    await start({ version: "v9", buildStatus: () => build });
    const reply = await sendRaw(server.port, "/api/factoryd", auth);
    expect(JSON.parse(reply.body.toString())).toEqual({ version: "v9", build });
    const sse = clients[clients.push(openSse(server.port, "/api/events", auth)) - 1]!;
    await vi.waitFor(() => expect(server.sseClientCount()).toBe(1));
    server.publishBuildStatus(build);
    const message = await sse.next((m) => m.event === "factoryd");
    expect(message.data).toEqual({ kind: "factoryd", build });
  });
});

describe("GET /api/events", () => {
  function seedTwo() {
    const alpha = store.upsertProject({ mainPath: "/p/alpha", slug: "alpha" });
    const beta = store.upsertProject({ mainPath: "/p/beta", slug: "beta" });
    const run = store.createRun({ projectId: alpha.id, taskId: "TASK-1", state: "implement", factoryVersion: "v" });
    const other = store.createRun({ projectId: beta.id, taskId: "TASK-1", state: "implement", factoryVersion: "v" });
    return { alpha, beta, run, other };
  }

  function track(c: SseClient): SseClient {
    clients.push(c);
    return c;
  }

  it("requires the token", async () => {
    await start();
    const reply = await sendRaw(server.port, "/api/events", {});
    expect(reply.status).toBe(401);
    expect(server.sseClientCount()).toBe(0);
  });

  it("streams run and step changes with row summaries and event ids for events", async () => {
    const { alpha, run } = seedTwo();
    await start();
    const sse = track(openSse(server.port, "/api/events", auth));
    expect(await sse.status).toBe(200);
    await vi.waitFor(() => expect(server.sseClientCount()).toBe(1));

    store.updateRun(run.id, { state: "review" });
    const runMsg = await sse.next((m) => m.event === "run");
    expect(runMsg.data).toEqual({
      kind: "run",
      id: run.id,
      projectSlug: "alpha",
      taskId: "TASK-1",
      state: "review",
      outcome: null,
      updatedAt: store.getRun(run.id)!.updatedAt,
      status: { kind: "working", role: null, step: null, startedAt: null },
    });

    const step = store.createStep({ runId: run.id, role: "review", state: "running", model: "sonnet", startedAt: 4_000 });
    store.recordSessionMetrics(step.id, { costUsd: 0.75 });
    const stepMsg = await sse.next((m) => m.event === "step" && m.data.costUsd === 0.75);
    expect(stepMsg.data).toMatchObject({ kind: "step", id: step.id, runId: run.id, role: "review", state: "running", model: "sonnet", endedAt: null });
    expect(stepMsg.data.runStatus).toEqual({ kind: "working", role: "review", step: step.ordinal, startedAt: 4_000 });

    const event = store.appendEvent({ projectId: alpha.id, kind: "task-changed", taskId: "TASK-1", payload: { runId: run.id } });
    const eventMsg = await sse.next((m) => m.event === "event");
    expect(eventMsg.id).toBe(String(event.id));
    expect(eventMsg.data).toEqual({ kind: "event", id: event.id, runId: run.id, projectSlug: "alpha", taskId: "TASK-1" });
  });

  it("streams project changes with slug and id, respecting the project filter", async () => {
    const { alpha, other } = seedTwo();
    await start();
    const byProject = track(openSse(server.port, "/api/events?project=alpha", auth));
    await vi.waitFor(() => expect(server.sseClientCount()).toBe(1));

    store.setProjectWarning(other.id, "k", "other warning");
    store.setProjectWarning(alpha.id, "k", "alpha warning");
    const msg = await byProject.next((m) => m.event === "project");
    expect(msg.data).toEqual({ kind: "project", id: alpha.id, slug: "alpha" });
    expect(byProject.messages.filter((m) => m.event === "project")).toHaveLength(1);
  });

  it("filters by project and by run", async () => {
    const { alpha, run, other } = seedTwo();
    const second = store.createRun({ projectId: alpha.id, taskId: "TASK-2", state: "implement", factoryVersion: "v" });
    await start();
    const byProject = track(openSse(server.port, "/api/events?project=alpha", auth));
    const byRun = track(openSse(server.port, `/api/events?run=${second.id}`, auth));
    await vi.waitFor(() => expect(server.sseClientCount()).toBe(2));

    store.updateRun(other.id, { state: "review" });
    store.updateRun(run.id, { state: "review" });
    store.updateRun(second.id, { state: "review" });
    await byProject.next((m) => m.event === "run" && m.data.id === second.id);
    await byRun.next((m) => m.event === "run" && m.data.id === second.id);
    expect(byProject.messages.filter((m) => m.event === "run").map((m) => m.data.id)).toEqual([run.id, second.id]);
    expect(byRun.messages.filter((m) => m.event === "run").map((m) => m.data.id)).toEqual([second.id]);

    expect((await sendRaw(server.port, "/api/events?project=nope", auth)).status).toBe(404);
    expect((await sendRaw(server.port, "/api/events?run=999", auth)).status).toBe(404);
  });

  it("sends heartbeats and unsubscribes when the client disconnects", async () => {
    seedTwo();
    await start({ sseHeartbeatMs: 20 });
    const sse = openSse(server.port, "/api/events", auth);
    await sse.next((m) => m.comment === "heartbeat");
    expect(server.sseClientCount()).toBe(1);
    sse.close();
    await vi.waitFor(() => expect(server.sseClientCount()).toBe(0));
  });

  it("closes open streams when the server closes, without hanging", async () => {
    seedTwo();
    await start();
    track(openSse(server.port, "/api/events", auth));
    track(openSse(server.port, "/api/events", auth));
    await vi.waitFor(() => expect(server.sseClientCount()).toBe(2));
    await server.close();
    expect(server.sseClientCount()).toBe(0);
  });

  it("formats event-kind messages with an id line and other kinds without", () => {
    expect(formatSseMessage({ kind: "event", id: 7, runId: null, projectSlug: "a", taskId: null })).toBe(
      'event: event\nid: 7\ndata: {"kind":"event","id":7,"runId":null,"projectSlug":"a","taskId":null}\n\n',
    );
    expect(formatSseMessage({ kind: "step", id: 1, runId: 2, role: "r", state: "s", model: null, costUsd: null, endedAt: null, runStatus: null })).not.toContain("id: ");
  });
});
