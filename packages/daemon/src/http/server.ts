import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Store } from "@factory/core";
import { type Logger, silentLogger } from "../logger.js";
import type { AssignToFactoryFn } from "../assign.js";
import { API_PREFIX, type BaseBranchResolver, type ProjectStatusesFn, type ReplyFn, type AbortFn, type RetryFn, type ResumeFn, type ApproveFn, type ApprovePlanFn, type SendBackFn, type ResolveConflictsFn, type TaskDetailReader, type WatcherStatusFn, registerApiRoutes } from "./api-routes.js";
import { HTTP_HOST, STATUS, TOKEN_QUERY_PARAM, checkHostAndOrigin, generateToken, isRequestAuthorized, sessionCookie, tokensMatch } from "./auth.js";
import { type BuildStatus, SSE_HEARTBEAT_MS, SseHub } from "./events.js";
import { defaultWebDistDir, serveWebApp } from "./static.js";
import { createTranscriptFinder } from "./transcripts.js";
import { HttpError, Router, sendError, sendJson } from "./router.js";

const ROOT_PATH = "/";

export interface HttpServerOptions {
  store: Store;
  token: string;
  /**
   * Secret the persistent browser session cookie carries, normally from
   * loadOrCreateSessionSecret; defaults to a random one that lasts only this server.
   */
  sessionSecret?: string;
  /** Port to bind on 127.0.0.1; 0 picks a free port. */
  port: number;
  /** FACTORY_HOME, where run evidence folders live. */
  home: string;
  /** Defaults to reading baseBranch from the project's factory.yml. */
  resolveBaseBranch?: BaseBranchResolver;
  /** Defaults to reading task detail through a BacklogAdapter in the project's main checkout. */
  readTaskDetail?: TaskDetailReader;
  /** Folder of Claude Code session transcripts; defaults to `projects/` under CLAUDE_CONFIG_DIR or ~/.claude. */
  claudeProjectsDir?: string;
  /** Folder holding the built web app; defaults to the `@factory/web` package's `dist/`. */
  webDistDir?: string;
  /** Watch state per project main path; defaults to "not-watched" for every project. */
  watcherStatus?: WatcherStatusFn;
  /** Statuses per project main path; defaults to none. */
  projectStatuses?: ProjectStatusesFn;
  isProjectConfigured?: (mainPath: string) => boolean;
  /** Answers POST /api/runs/:id/reply, normally `(id, text) => engine.reply(id, text)`; without it the route answers 503. */
  reply?: ReplyFn;
  /** Answers POST /api/runs/:id/abort, normally `(id, actor) => engine.abortRun(id, actor)`; without it the route answers 503. */
  abort?: AbortFn;
  /** Answers POST /api/runs/:id/retry, normally `(id, actor) => engine.retryRun(id, actor)`; without it the route answers 503. */
  retry?: RetryFn;
  /** Answers POST /api/runs/:id/resume, normally `(id, actor, limits) => engine.resumeRun(id, actor, limits)`; without it the route answers 503. */
  resume?: ResumeFn;
  /** Answers POST /api/runs/:id/approve, normally `(id, actor) => engine.approveRun(id, actor)`; without it the route answers 503. */
  approve?: ApproveFn;
  /** Answers POST /api/runs/:id/approve-plan, normally `(id, actor) => engine.approvePlan(id, actor)`; without it the route answers 503. */
  approvePlan?: ApprovePlanFn;
  /** Answers POST /api/runs/:id/send-back, normally `(id, comment, actor) => engine.sendBack(id, comment, actor)`; without it the route answers 503. */
  sendBack?: SendBackFn;
  /** Answers POST /api/runs/:id/resolve-conflicts, normally `(id, comment, actor) => engine.resolveMergeConflicts(id, comment, actor)`; without it the route answers 503. */
  resolveConflicts?: ResolveConflictsFn;
  assignToFactory?: AssignToFactoryFn;
  /** Interval between SSE heartbeat comments; defaults to SSE_HEARTBEAT_MS. */
  sseHeartbeatMs?: number;
  /** Version of the running factoryd, reported by GET /api/factoryd. */
  version?: string;
  /** Current build watcher state for GET /api/factoryd. */
  buildStatus?: () => BuildStatus;
  log?: Logger;
  now?: () => number;
}

export interface FactoryHttpServer {
  /** The bound port (differs from the requested one when that was 0). */
  port: number;
  router: Router;
  /** Number of open /api/events streams (each holds one store change listener). */
  sseClientCount(): number;
  /** Pushes the build watcher state to every open event stream. */
  publishBuildStatus(build: BuildStatus): void;
  /** Ends open event streams, stops listening and destroys open connections. */
  close(): Promise<void>;
}

/** Starts the factoryd HTTP server on 127.0.0.1. Rejects if the port cannot be bound. */
export async function startHttpServer(options: HttpServerOptions): Promise<FactoryHttpServer> {
  const log = options.log ?? silentLogger;
  const router = new Router();
  const sse = new SseHub(options.store, options.sseHeartbeatMs ?? SSE_HEARTBEAT_MS);
  registerApiRoutes(router, {
    store: options.store,
    home: options.home,
    sse,
    ...(options.version ? { version: options.version } : {}),
    ...(options.buildStatus ? { buildStatus: options.buildStatus } : {}),
    ...(options.watcherStatus ? { watcherStatus: options.watcherStatus } : {}),
    ...(options.projectStatuses ? { projectStatuses: options.projectStatuses } : {}),
    ...(options.isProjectConfigured ? { isProjectConfigured: options.isProjectConfigured } : {}),
    ...(options.resolveBaseBranch ? { resolveBaseBranch: options.resolveBaseBranch } : {}),
    ...(options.readTaskDetail ? { readTaskDetail: options.readTaskDetail } : {}),
    ...(options.claudeProjectsDir ? { findTranscript: createTranscriptFinder(options.claudeProjectsDir) } : {}),
    ...(options.reply ? { reply: options.reply } : {}),
    ...(options.abort ? { abort: options.abort } : {}),
    ...(options.retry ? { retry: options.retry } : {}),
    ...(options.resume ? { resume: options.resume } : {}),
    ...(options.approve ? { approve: options.approve } : {}),
    ...(options.approvePlan ? { approvePlan: options.approvePlan } : {}),
    ...(options.sendBack ? { sendBack: options.sendBack } : {}),
    ...(options.resolveConflicts ? { resolveConflicts: options.resolveConflicts } : {}),
    ...(options.assignToFactory ? { assignToFactory: options.assignToFactory } : {}),
    ...(options.now ? { now: options.now } : {}),
    log,
  });

  const webDistDir = options.webDistDir ?? defaultWebDistDir();
  const sessionSecret = options.sessionSecret ?? generateToken();
  let boundPort = options.port;
  const server: Server = createServer((req, res) => {
    void handle(req, res).catch((err: unknown) => {
      log.error("http handler failed", { url: req.url, error: (err as Error).message });
      if (!res.headersSent) sendError(res, STATUS.internalError, "internal", "internal server error");
      else res.destroy();
    });
  });

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const rejection = checkHostAndOrigin(req, boundPort);
    if (rejection) return sendError(res, rejection.status, rejection.code, rejection.message);

    const url = new URL(req.url ?? ROOT_PATH, `http://${req.headers.host}`);
    if (url.pathname === ROOT_PATH && url.searchParams.has(TOKEN_QUERY_PARAM)) return handleRootToken(url, res);

    const isApi = url.pathname === API_PREFIX || url.pathname.startsWith(`${API_PREFIX}/`);
    if (!isApi) return handleWebApp(req, url, res);
    if (!isRequestAuthorized(req, boundPort, options.token, sessionSecret)) {
      return sendError(res, STATUS.unauthorized, "unauthorized", "missing or invalid token");
    }

    const match = router.match(req.method ?? "", url.pathname);
    if (match.kind === "not-found") return sendError(res, STATUS.notFound, "not-found", `no route for ${url.pathname}`);
    if (match.kind === "method-not-allowed") {
      return sendError(res, STATUS.methodNotAllowed, "method-not-allowed", `${req.method} is not allowed here`, {
        Allow: match.allowed.join(", "),
      });
    }
    try {
      const body = await match.handler({ req, res, params: match.params, query: url.searchParams });
      if (body !== undefined) sendJson(res, STATUS.ok, body);
    } catch (err) {
      if (err instanceof HttpError) return sendError(res, err.status, err.code, err.message);
      throw err;
    }
  }

  /** `/?token=<t>` with the API token sets the persistent session cookie and redirects to `/`. */
  function handleRootToken(url: URL, res: ServerResponse): void {
    if (!tokensMatch(options.token, url.searchParams.get(TOKEN_QUERY_PARAM) ?? "")) {
      return sendError(res, STATUS.unauthorized, "unauthorized", "invalid token");
    }
    res.writeHead(STATUS.seeOther, { Location: ROOT_PATH, "Set-Cookie": sessionCookie(sessionSecret, boundPort) });
    res.end();
  }

  /**
   * Serves the built web app (no token needed) for GET and HEAD: a real file under the
   * dist folder, otherwise index.html so client-side routes load on reload.
   */
  async function handleWebApp(req: IncomingMessage, url: URL, res: ServerResponse): Promise<void> {
    const method = req.method ?? "";
    if (method === "GET" || method === "HEAD") {
      if (await serveWebApp(webDistDir, url.pathname, res, method === "HEAD")) return;
      if (url.pathname === ROOT_PATH) {
        return sendError(res, STATUS.notFound, "no-web-app", "the web app is not built; run the web package build or use /api");
      }
    }
    sendError(res, STATUS.notFound, "not-found", `no route for ${url.pathname}`);
  }

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, HTTP_HOST, () => {
      server.off("error", reject);
      resolve();
    });
  });
  boundPort = (server.address() as AddressInfo).port;
  server.on("error", (err) => log.error("http server error", { error: err.message }));

  let closing: Promise<void> | undefined;
  const close = (): Promise<void> => {
    closing ??= new Promise<void>((resolve) => {
      sse.closeAll();
      server.close(() => resolve());
      server.closeAllConnections();
    });
    return closing;
  };
  return { port: boundPort, router, sseClientCount: () => sse.clientCount, publishBuildStatus: (build) => sse.broadcast({ kind: "factoryd", build }), close };
}
