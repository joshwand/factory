import type { Dirent } from "node:fs";
import { type FileHandle, lstat, open, readdir, realpath, stat } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import path from "node:path";
import { EVIDENCE_DIR, RUNS_DIR } from "@factory/core";
import { STATUS } from "./auth.js";

export const DEFAULT_CONTENT_TYPE = "application/octet-stream";
const TEXT_PLAIN = "text/plain; charset=utf-8";

/**
 * Content types by lower-case extension. HTML is served as plain text so an evidence
 * file can never run script on the factoryd origin.
 */
export const EVIDENCE_CONTENT_TYPES: Readonly<Record<string, string>> = {
  ".md": "text/markdown; charset=utf-8",
  ".txt": TEXT_PLAIN,
  ".log": TEXT_PLAIN,
  ".patch": TEXT_PLAIN,
  ".diff": TEXT_PLAIN,
  ".html": TEXT_PLAIN,
  ".htm": TEXT_PLAIN,
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webm": "video/webm",
  ".mp4": "video/mp4",
};

/** Blocks script, plugins and framing for anything served from the evidence folder. */
export const EVIDENCE_CSP = "default-src 'none'; img-src 'self'; media-src 'self'; sandbox";
const NUL = "\0";
const BACKSLASH = "\\";

export interface EvidenceEntry {
  /** Path relative to the evidence root, "/"-separated. */
  path: string;
  size: number;
  mtime: number;
}

export function evidenceRoot(home: string, runId: number): string {
  return path.join(home, RUNS_DIR, String(runId), EVIDENCE_DIR);
}

/**
 * The run's evidence root when it is safe to read: it exists, is not a symlink, and its real
 * path is the one computed from the factory home and run id (so no folder above it is a
 * symlink either). Otherwise undefined, which callers treat as no evidence.
 */
export async function trustedEvidenceRoot(home: string, runId: number): Promise<string | undefined> {
  const root = evidenceRoot(home, runId);
  try {
    if ((await lstat(root)).isSymbolicLink()) return undefined;
    const expected = path.join(await realpath(home), RUNS_DIR, String(runId), EVIDENCE_DIR);
    return (await realpath(root)) === expected ? root : undefined;
  } catch {
    return undefined;
  }
}

export function contentTypeFor(filePath: string): string {
  return EVIDENCE_CONTENT_TYPES[path.extname(filePath).toLowerCase()] ?? DEFAULT_CONTENT_TYPE;
}

/**
 * Lists regular files under the evidence root, recursively. Symlinks are not followed or
 * listed. A missing root lists nothing.
 */
export async function listEvidence(root: string): Promise<EvidenceEntry[]> {
  const out: EvidenceEntry[] = [];
  async function walk(dir: string, prefix: string): Promise<void> {
    let entries: Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, relative);
      else if (entry.isFile()) {
        const st = await stat(full);
        out.push({ path: relative, size: st.size, mtime: st.mtimeMs });
      }
    }
  }
  await walk(root, "");
  return out;
}

export interface OpenedEvidence {
  handle: FileHandle;
  size: number;
  mtime: number;
  contentType: string;
}

/**
 * Opens one evidence file from an already-decoded relative path, or returns undefined when
 * the path contains NUL or a backslash, escapes the root (also through symlinks), is
 * missing, or is not a regular file.
 */
export async function openEvidenceFile(root: string, relative: string): Promise<OpenedEvidence | undefined> {
  if (relative.length === 0 || relative.includes(NUL) || relative.includes(BACKSLASH)) return undefined;
  let realRoot: string;
  let realTarget: string;
  try {
    realRoot = await realpath(root);
    realTarget = await realpath(path.resolve(root, relative));
  } catch {
    return undefined;
  }
  if (!realTarget.startsWith(realRoot + path.sep)) return undefined;
  let handle: FileHandle;
  try {
    handle = await open(realTarget, "r");
  } catch {
    return undefined;
  }
  const st = await handle.stat();
  if (!st.isFile()) {
    await handle.close();
    return undefined;
  }
  return { handle, size: st.size, mtime: st.mtimeMs, contentType: contentTypeFor(realTarget) };
}

/** Writes headers for an opened evidence file and streams its body (none for HEAD). */
export function streamEvidence(res: ServerResponse, file: OpenedEvidence, headOnly: boolean): Promise<void> {
  return streamFile(res, file, headOnly, {
    "Content-Type": file.contentType,
    "Content-Security-Policy": EVIDENCE_CSP,
    "Cache-Control": "no-store",
  });
}

/** Writes 200 with the given headers (plus length, mtime and nosniff) and streams the file (no body for HEAD). */
export function streamFile(
  res: ServerResponse,
  file: OpenedEvidence,
  headOnly: boolean,
  headers: Record<string, string>,
): Promise<void> {
  res.writeHead(STATUS.ok, {
    ...headers,
    "Content-Length": file.size,
    "Last-Modified": new Date(file.mtime).toUTCString(),
    "X-Content-Type-Options": "nosniff",
  });
  if (headOnly) {
    res.end();
    return file.handle.close();
  }
  return new Promise<void>((resolve) => {
    const stream = file.handle.createReadStream({ autoClose: true });
    stream.on("error", () => {
      res.destroy();
      resolve();
    });
    stream.on("close", () => resolve());
    res.on("close", () => stream.destroy());
    stream.pipe(res);
  });
}
