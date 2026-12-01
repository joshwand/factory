import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";

export const HTTP_HOST = "127.0.0.1";
export const LOCALHOST_NAME = "localhost";
/** Cookies are not port-scoped, so the name carries the port to keep instances on different ports apart. */
export const TOKEN_COOKIE_PREFIX = "factory_token_";

export function tokenCookieName(port: number): string {
  return `${TOKEN_COOKIE_PREFIX}${port}`;
}
export const TOKEN_QUERY_PARAM = "token";
export const TOKEN_BYTES = 32;
const BEARER_PREFIX = "Bearer ";

export const STATUS = {
  ok: 200,
  seeOther: 303,
  badRequest: 400,
  unauthorized: 401,
  forbidden: 403,
  notFound: 404,
  methodNotAllowed: 405,
  conflict: 409,
  payloadTooLarge: 413,
  misdirected: 421,
  internalError: 500,
  unavailable: 503,
} as const;

/** Methods a browser may send without an Origin header on a same-origin navigation. */
export const SAFE_METHODS: ReadonlySet<string> = new Set(["GET", "HEAD"]);

/** A fresh API token: 32 random bytes, base64url. */
export function generateToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

/**
 * Compares two tokens in constant time. Both sides are hashed first so inputs of
 * different lengths still go through timingSafeEqual without leaking the length.
 */
export function tokensMatch(expected: string, candidate: string | undefined): boolean {
  if (candidate === undefined || candidate.length === 0) return false;
  const a = createHash("sha256").update(expected).digest();
  const b = createHash("sha256").update(candidate).digest();
  return timingSafeEqual(a, b);
}

export function allowedHosts(port: number): string[] {
  return [`${HTTP_HOST}:${port}`, `${LOCALHOST_NAME}:${port}`];
}

export function allowedOrigins(port: number): string[] {
  return allowedHosts(port).map((host) => `http://${host}`);
}

/** The base URL a browser should use for the server on this port. */
export function baseUrl(port: number): string {
  return `http://${HTTP_HOST}:${port}`;
}

/** The URL that bootstraps the auth cookie and lands on the web app. */
export function buildOpenUrl(port: number, token: string): string {
  const url = new URL("/", baseUrl(port));
  url.searchParams.set(TOKEN_QUERY_PARAM, token);
  return url.toString();
}

export function tokenCookie(token: string, port: number): string {
  return `${tokenCookieName(port)}=${token}; HttpOnly; SameSite=Strict; Path=/`;
}

export function parseCookies(header: string | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!header) return cookies;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    cookies.set(part.slice(0, eq).trim(), part.slice(eq + 1).trim());
  }
  return cookies;
}

/** The token a request presents, from the Authorization bearer header or else the cookie. */
export function presentedToken(req: IncomingMessage, port: number): string | undefined {
  const authorization = req.headers.authorization;
  if (authorization?.startsWith(BEARER_PREFIX)) return authorization.slice(BEARER_PREFIX.length).trim();
  return parseCookies(req.headers.cookie).get(tokenCookieName(port));
}

export type RequestRejection = { status: number; code: string; message: string };

/**
 * Host must name this server exactly (blocks DNS rebinding). Origin, when present,
 * must be this server; a request without Origin is accepted only for GET and HEAD.
 */
export function checkHostAndOrigin(req: IncomingMessage, port: number): RequestRejection | undefined {
  const host = req.headers.host;
  if (!host || !allowedHosts(port).includes(host)) {
    return { status: STATUS.misdirected, code: "bad-host", message: `Host must be one of ${allowedHosts(port).join(", ")}` };
  }
  const origin = req.headers.origin;
  if (origin === undefined) {
    if (SAFE_METHODS.has(req.method ?? "")) return undefined;
    return { status: STATUS.forbidden, code: "missing-origin", message: "Origin header is required for this method" };
  }
  if (!allowedOrigins(port).includes(origin)) {
    return { status: STATUS.forbidden, code: "bad-origin", message: "Origin is not allowed" };
  }
  return undefined;
}
