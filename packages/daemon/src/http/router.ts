import type { IncomingMessage, ServerResponse } from "node:http";

export const JSON_CONTENT_TYPE = "application/json; charset=utf-8";

/** An error a handler throws to answer with `{error: {code, message}}`. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export interface RouteContext {
  req: IncomingMessage;
  res: ServerResponse;
  params: Record<string, string>;
  query: URLSearchParams;
}

/**
 * A handler returns a JSON-serialisable body (sent with 200), or undefined when it
 * wrote the response itself (streams, files).
 */
export type RouteHandler = (ctx: RouteContext) => unknown;

interface Route {
  method: string;
  segments: string[];
  handler: RouteHandler;
}

export type RouteMatch =
  | { kind: "found"; handler: RouteHandler; params: Record<string, string> }
  | { kind: "method-not-allowed"; allowed: string[] }
  | { kind: "not-found" };

const PARAM_PREFIX = ":";
/** A final `*name` segment captures the rest of the path (one or more segments, joined by "/"). */
const REST_PREFIX = "*";
const PATH_SEPARATOR = "/";
const HEAD_METHOD = "HEAD";
const GET_METHOD = "GET";
const POST_METHOD = "POST";

function splitPath(pathname: string): string[] {
  return pathname.split("/").filter((s) => s.length > 0);
}

/** Path patterns with `:name` and a trailing `*name` segment; HEAD is answered by the GET handler. */
export class Router {
  private readonly routes: Route[] = [];

  get(pattern: string, handler: RouteHandler): this {
    return this.add(GET_METHOD, pattern, handler);
  }

  post(pattern: string, handler: RouteHandler): this {
    return this.add(POST_METHOD, pattern, handler);
  }

  add(method: string, pattern: string, handler: RouteHandler): this {
    this.routes.push({ method, segments: splitPath(pattern), handler });
    return this;
  }

  match(method: string, pathname: string): RouteMatch {
    const segments = splitPath(pathname);
    const lookup = method === HEAD_METHOD ? GET_METHOD : method;
    const allowed: string[] = [];
    for (const route of this.routes) {
      const params = matchSegments(route.segments, segments);
      if (!params) continue;
      if (route.method === lookup) return { kind: "found", handler: route.handler, params };
      allowed.push(route.method);
    }
    return allowed.length > 0 ? { kind: "method-not-allowed", allowed } : { kind: "not-found" };
  }
}

function decodeSegment(segment: string): string | undefined {
  try {
    return decodeURIComponent(segment);
  } catch {
    return undefined;
  }
}

function matchSegments(pattern: string[], actual: string[]): Record<string, string> | undefined {
  const rest = pattern.at(-1)?.startsWith(REST_PREFIX) ? pattern.at(-1)! : undefined;
  const fixed = rest ? pattern.length - 1 : pattern.length;
  if (rest ? actual.length <= fixed : actual.length !== fixed) return undefined;
  const params: Record<string, string> = {};
  for (let i = 0; i < fixed; i++) {
    const p = pattern[i]!;
    const a = decodeSegment(actual[i]!);
    if (a === undefined) return undefined;
    if (p.startsWith(PARAM_PREFIX)) params[p.slice(PARAM_PREFIX.length)] = a;
    else if (p !== a) return undefined;
  }
  if (rest) {
    const decoded: string[] = [];
    for (const segment of actual.slice(fixed)) {
      const a = decodeSegment(segment);
      if (a === undefined) return undefined;
      decoded.push(a);
    }
    params[rest.slice(REST_PREFIX.length)] = decoded.join(PATH_SEPARATOR);
  }
  return params;
}

export function sendJson(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": JSON_CONTENT_TYPE,
    "Content-Length": Buffer.byteLength(text),
    "Cache-Control": "no-store",
    ...headers,
  });
  res.end(text);
}

export function sendError(res: ServerResponse, status: number, code: string, message: string, headers: Record<string, string> = {}): void {
  sendJson(res, status, { error: { code, message } }, headers);
}

/**
 * Reads and parses a JSON request body. Throws HttpError 413 beyond maxBytes and 400 `bad-request`
 * when the body is not valid JSON.
 */
export async function readJsonBody(req: IncomingMessage, maxBytes: number): Promise<unknown> {
  return parseJsonBody(await readBodyBytes(req, maxBytes));
}

/** Like readJsonBody, but an empty body gives undefined instead of an error. */
export async function readOptionalJsonBody(req: IncomingMessage, maxBytes: number): Promise<unknown> {
  const bytes = await readBodyBytes(req, maxBytes);
  return bytes.length === 0 ? undefined : parseJsonBody(bytes);
}

async function readBodyBytes(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > maxBytes) throw tooLarge(maxBytes);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    size += buf.length;
    if (size > maxBytes) throw tooLarge(maxBytes);
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

function parseJsonBody(bytes: Buffer): unknown {
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new HttpError(400, "bad-request", "body is not valid JSON");
  }
}

function tooLarge(maxBytes: number): HttpError {
  return new HttpError(413, "payload-too-large", `body exceeds ${maxBytes} bytes`);
}
