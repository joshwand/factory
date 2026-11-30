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

/**
 * Proxy settings sending /api to factoryd with the bearer token. The Host and Origin headers are
 * rewritten to the daemon's own loopback address so its Host/Origin checks pass; the responses
 * (including the SSE stream) pass through unbuffered.
 */
export function apiProxy(info: DaemonInfo): Record<string, ProxyOptions> {
  const host = `${LOOPBACK_HOST}:${info.port}`;
  const origin = `http://${host}`;
  return {
    [API_PROXY_PREFIX]: {
      target: origin,
      changeOrigin: false,
      headers: { Authorization: `Bearer ${info.token}`, Host: host, Origin: origin },
    },
  };
}

/** The proxy for the dev server, or an empty one (with a console message) when factoryd.json is missing. */
export function devProxy(env: NodeJS.ProcessEnv = process.env): Record<string, ProxyOptions> {
  const info = readDaemonInfo(env);
  if (!info) {
    console.warn(
      `[factory web] ${DAEMON_INFO_FILE} not found (or has no port and token) under ${FACTORY_HOME_ENV} or ~/${DEFAULT_FACTORY_HOME_DIR}; ` +
        `the ${API_PROXY_PREFIX} proxy is off. Start factoryd (factory start) and restart the dev server.`,
    );
    return {};
  }
  return apiProxy(info);
}
