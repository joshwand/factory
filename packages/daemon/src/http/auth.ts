import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage } from "node:http";

export const HTTP_HOST = "127.0.0.1";
export const LOCALHOST_NAME = "localhost";
/** Cookies are not port-scoped, so the name carries the port to keep instances on different ports apart. */
export const TOKEN_COOKIE_PREFIX = "factory_token_";

/** The browser session cookie, holding the session secret; named per port like the token cookie. */
export const SESSION_COOKIE_PREFIX = "factory_session_";
/** 400 days, the longest lifetime browsers honour for a cookie. */
export const SESSION_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

export function tokenCookieName(port: number): string {
  return `${TOKEN_COOKIE_PREFIX}${port}`;
}

export function sessionCookieName(port: number): string {
  return `${SESSION_COOKIE_PREFIX}${port}`;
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

/** Persistent cookie set by `/?token=`; it stays valid across restarts while the session secret file is unchanged. */
export function sessionCookie(secret: string, port: number): string {
  return `${sessionCookieName(port)}=${secret}; Max-Age=${SESSION_COOKIE_MAX_AGE_SECONDS}; HttpOnly; SameSite=Strict; Path=/`;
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

/**
 * True when the request carries the API token as a bearer header or in the token cookie,
 * or the session secret in the session cookie. Every comparison runs in constant time.
 */
export function isRequestAuthorized(req: IncomingMessage, port: number, token: string, sessionSecret: string): boolean {
  const authorization = req.headers.authorization;
  const bearer = authorization?.startsWith(BEARER_PREFIX) ? authorization.slice(BEARER_PREFIX.length).trim() : undefined;
  const cookies = parseCookies(req.headers.cookie);
  const bearerOk = tokensMatch(token, bearer);
  const tokenCookieOk = tokensMatch(token, cookies.get(tokenCookieName(port)));
  const sessionCookieOk = tokensMatch(sessionSecret, cookies.get(sessionCookieName(port)));
  return bearerOk || tokenCookieOk || sessionCookieOk;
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
