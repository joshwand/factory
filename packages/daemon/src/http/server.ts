import { type IncomingMessage, type Server, type ServerResponse, createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Store } from "@factory/core";
import { type Logger, silentLogger } from "../logger.js";
import { API_PREFIX, type BaseBranchResolver, registerApiRoutes } from "./api-routes.js";
import { HTTP_HOST, STATUS, TOKEN_QUERY_PARAM, checkHostAndOrigin, presentedToken, tokenCookie, tokensMatch } from "./auth.js";
import { SSE_HEARTBEAT_MS, SseHub } from "./events.js";
import { HttpError, Router, sendError, sendJson } from "./router.js";

const ROOT_PATH = "/";

export interface HttpServerOptions {
  store: Store;
  token: string;
  /** Port to bind on 127.0.0.1; 0 picks a free port. */
  port: number;
  /** FACTORY_HOME, where run evidence folders live. */
  home: string;
  /** Defaults to reading baseBranch from the project's factory.yml. */
  resolveBaseBranch?: BaseBranchResolver;
  /** Interval between SSE heartbeat comments; defaults to SSE_HEARTBEAT_MS. */
  sseHeartbeatMs?: number;
  log?: Logger;
  now?: () => number;
}

export interface FactoryHttpServer {
  /** The bound port (differs from the requested one when that was 0). */
  port: number;
  router: Router;
  /** Number of open /api/events streams (each holds one store change listener). */
  sseClientCount(): number;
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
    ...(options.resolveBaseBranch ? { resolveBaseBranch: options.resolveBaseBranch } : {}),
    ...(options.now ? { now: options.now } : {}),
  });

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
    if (url.pathname === ROOT_PATH) return handleRoot(url, res);

    const isApi = url.pathname === API_PREFIX || url.pathname.startsWith(`${API_PREFIX}/`);
    if (!isApi) return sendError(res, STATUS.notFound, "not-found", `no route for ${url.pathname}`);
    if (!tokensMatch(options.token, presentedToken(req, boundPort))) {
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

  /**
   * `/?token=<t>` sets the auth cookie and redirects to `/`. The web app is not served
   * yet, so `/` itself answers 404 JSON.
   */
  function handleRoot(url: URL, res: ServerResponse): void {
    const token = url.searchParams.get(TOKEN_QUERY_PARAM);
    if (token !== null) {
      if (!tokensMatch(options.token, token)) {
        return sendError(res, STATUS.unauthorized, "unauthorized", "invalid token");
      }
      res.writeHead(STATUS.seeOther, { Location: ROOT_PATH, "Set-Cookie": tokenCookie(options.token, boundPort) });
      res.end();
      return;
    }
    sendError(res, STATUS.notFound, "no-web-app", "the web app is not served yet; use /api");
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
  return { port: boundPort, router, sseClientCount: () => sse.clientCount, close };
}
