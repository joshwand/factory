import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ProxyOptions } from "vite";

export const FACTORY_HOME_ENV = "FACTORY_HOME";
export const DEFAULT_FACTORY_HOME_DIR = ".factory";
export const DAEMON_INFO_FILE = "factoryd.json";
export const API_PROXY_PREFIX = "/api";
const LOOPBACK_HOST = "127.0.0.1";

export interface DaemonInfo {
  port: number;
  token: string;
}

/** Reads port and token from `<factory home>/factoryd.json`; undefined when the file is missing or incomplete. */
export function readDaemonInfo(env: NodeJS.ProcessEnv = process.env): DaemonInfo | undefined {
  const home = env[FACTORY_HOME_ENV] || join(homedir(), DEFAULT_FACTORY_HOME_DIR);
  const file = join(home, DAEMON_INFO_FILE);
  if (!existsSync(file)) return undefined;
  const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<DaemonInfo>;
  if (typeof parsed.port !== "number" || typeof parsed.token !== "string") return undefined;
  return { port: parsed.port, token: parsed.token };
}

export const STATUS_FORBIDDEN = 403;
export const STATUS_BAD_GATEWAY = 502;

export type ProxyDecision =
  | { action: "forward"; headers: Record<string, string> }
  | { action: "reject"; status: number; message: string };

/**
 * Decides what to do with one /api request. The Host and Origin headers are rewritten to the daemon's
 * loopback address so its Host/Origin checks pass, but only when the browser's Origin is absent or the
 * dev server's own; any other Origin is rejected without forwarding. `info` is the current content of
 * factoryd.json, or an Error when it could not be read or parsed.
 */
export function decideProxyRequest(input: {
  origin: string | undefined;
  requestHost: string | undefined;
  info: DaemonInfo | undefined | Error;
}): ProxyDecision {
  const { origin, requestHost, info } = input;
  if (origin !== undefined && origin !== `http://${requestHost}`) {
    return { action: "reject", status: STATUS_FORBIDDEN, message: `[factory web] refusing cross-origin request from ${origin}` };
  }
  if (info === undefined || info instanceof Error) {
    const why = info instanceof Error ? `could not be read (${info.message})` : "is missing or incomplete";
    return {
      action: "reject",
      status: STATUS_BAD_GATEWAY,
      message: `[factory web] ${DAEMON_INFO_FILE} ${why}; is factoryd running? Start it with factory start.`,
    };
  }
  const host = `${LOOPBACK_HOST}:${info.port}`;
  return { action: "forward", headers: { Authorization: `Bearer ${info.token}`, Host: host, Origin: `http://${host}` } };
}

/** Reads factoryd.json, returning the parse or read error instead of throwing (the file may be half-written). */
export function tryReadDaemonInfo(env: NodeJS.ProcessEnv = process.env): DaemonInfo | undefined | Error {
  try {
    return readDaemonInfo(env);
  } catch (error) {
    return error instanceof Error ? error : new Error(String(error));
  }
}

/**
 * Proxy settings sending /api to factoryd with the bearer token. The token is read from
 * factoryd.json on every request (via the proxy `bypass` hook, which can also answer the request
 * itself), so a factoryd restart is picked up. The target port is fixed at startup; a changed port
 * only logs a warning. Responses (including the SSE stream) pass through unbuffered.
 */
export function apiProxy(
  info: DaemonInfo,
  readInfo: () => DaemonInfo | undefined | Error = () => tryReadDaemonInfo(),
  warn: (message: string) => void = (m) => console.warn(m),
): Record<string, ProxyOptions> {
  let warnedPort: number | undefined;
  return {
    [API_PROXY_PREFIX]: {
      target: `http://${LOOPBACK_HOST}:${info.port}`,
      changeOrigin: false,
      bypass: (req, res) => {
        const current = readInfo();
        if (current && !(current instanceof Error) && current.port !== info.port && warnedPort !== current.port) {
          warnedPort = current.port;
          warn(`[factory web] factoryd now listens on port ${current.port}, but this dev server still proxies to ${info.port}; restart it.`);
        }
        const decision = decideProxyRequest({ origin: req.headers.origin, requestHost: req.headers.host, info: current });
        if (decision.action === "forward") {
          for (const [name, value] of Object.entries(decision.headers)) req.headers[name.toLowerCase()] = value;
          return undefined;
        }
        res?.writeHead(decision.status, { "Content-Type": "text/plain" }).end(decision.message);
        return req.url;
      },
    },
  };
}

/** The proxy for the dev server, or an empty one (with a console message) when factoryd.json is missing. */
export function devProxy(env: NodeJS.ProcessEnv = process.env): Record<string, ProxyOptions> {
  const info = tryReadDaemonInfo(env);
  if (!info || info instanceof Error) {
    console.warn(
      `[factory web] ${DAEMON_INFO_FILE} not found (or has no port and token) under ${FACTORY_HOME_ENV} or ~/${DEFAULT_FACTORY_HOME_DIR}; ` +
        `the ${API_PROXY_PREFIX} proxy is off. Start factoryd (factory start) and restart the dev server.`,
    );
    return {};
  }
  return apiProxy(info, () => tryReadDaemonInfo(env));
}
