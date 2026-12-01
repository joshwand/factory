import { realpath, stat } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_CONTENT_TYPE, type OpenedEvidence, openEvidenceFile, streamFile } from "./evidence.js";

/** The built web app, relative to this module (packages/daemon/{src,dist}/http -> packages/web/dist). */
export const WEB_DIST_RELATIVE_PATH = "../../../web/dist";
export const INDEX_FILE = "index.html";
const HTML_CONTENT_TYPE = "text/html; charset=utf-8";
const JS_CONTENT_TYPE = "text/javascript; charset=utf-8";
/** Vite fingerprints files under assets/, so they never change under one name. */
const IMMUTABLE_PREFIX = "assets/";
const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";
const REVALIDATE_CACHE_CONTROL = "no-cache";

/** Content types by lower-case extension for the web app's built files. */
export const WEB_CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".html": HTML_CONTENT_TYPE,
  ".js": JS_CONTENT_TYPE,
  ".mjs": JS_CONTENT_TYPE,
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

/** Default location of the built web app's `dist/` folder. */
export function defaultWebDistDir(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), WEB_DIST_RELATIVE_PATH);
}

export function webContentTypeFor(filePath: string): string {
  return WEB_CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? DEFAULT_CONTENT_TYPE;
}

/** True when the built web app (its index.html) exists in `distDir`. */
export async function webAppExists(distDir: string): Promise<boolean> {
  try {
    return (await stat(path.join(distDir, INDEX_FILE))).isFile();
  } catch {
    return false;
  }
}

function decodePath(pathname: string): string | undefined {
  try {
    return decodeURIComponent(pathname).replace(/^\/+/, "");
  } catch {
    return undefined;
  }
}

/**
 * Serves the file at `pathname` from `distDir`, or index.html when no regular file is
 * there (so client-side routes survive a reload). Returns false when index.html itself
 * is missing. Containment is the same check the evidence route uses, against the real
 * path of `distDir`.
 */
export async function serveWebApp(distDir: string, pathname: string, res: ServerResponse, headOnly: boolean): Promise<boolean> {
  const relative = decodePath(pathname);
  let realDist: string;
  try {
    realDist = await realpath(distDir);
  } catch {
    return false;
  }
  let file: OpenedEvidence | undefined = relative ? await openEvidenceFile(realDist, relative) : undefined;
  let served = relative ?? INDEX_FILE;
  if (!file) {
    file = await openEvidenceFile(realDist, INDEX_FILE);
    served = INDEX_FILE;
  }
  if (!file) return false;
  await streamFile(res, file, headOnly, {
    "Content-Type": webContentTypeFor(served),
    "Cache-Control": served.startsWith(IMMUTABLE_PREFIX) ? IMMUTABLE_CACHE_CONTROL : REVALIDATE_CACHE_CONTROL,
  });
  return true;
}
