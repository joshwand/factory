import { readdir, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** Session ids are UUID-like: letters, digits and hyphens only, so they cannot escape a folder. */
export const SESSION_ID_PATTERN = /^[A-Za-z0-9-]+$/;
export const CLAUDE_CONFIG_DIR_ENV = "CLAUDE_CONFIG_DIR";
export const DEFAULT_CLAUDE_DIR_NAME = ".claude";
export const CLAUDE_PROJECTS_DIR_NAME = "projects";
export const TRANSCRIPT_EXTENSION = ".jsonl";

/** Where Claude Code keeps per-project session transcripts. */
export function defaultClaudeProjectsDir(): string {
  const claudeDir = process.env[CLAUDE_CONFIG_DIR_ENV] || path.join(os.homedir(), DEFAULT_CLAUDE_DIR_NAME);
  return path.join(claudeDir, CLAUDE_PROJECTS_DIR_NAME);
}

/** How long a "not found" answer is reused before the projects folders are searched again. */
export const TRANSCRIPT_MISS_TTL_MS = 30_000;

/** Finds a session's transcript path, or null. */
export type TranscriptFinder = (sessionId: string | null) => Promise<string | null>;

/**
 * Looks for `<projectsDir>/<any folder>/<sessionId>.jsonl` and returns the first regular file.
 * Only readdir and stat are used; nothing is created or modified.
 */
export function createTranscriptFinder(
  projectsDir?: string,
  options: { now?: () => number; missTtlMs?: number } = {},
): TranscriptFinder {
  const now = options.now ?? Date.now;
  const missTtlMs = options.missTtlMs ?? TRANSCRIPT_MISS_TTL_MS;
  const found = new Map<string, string>();
  const missedAt = new Map<string, number>();

  const search = async (sessionId: string): Promise<string | null> => {
    const root = projectsDir ?? defaultClaudeProjectsDir();
    let folders: string[];
    try {
      folders = await readdir(root);
    } catch {
      return null;
    }
    for (const folder of folders.sort()) {
      const candidate = path.join(root, folder, `${sessionId}${TRANSCRIPT_EXTENSION}`);
      try {
        if ((await stat(candidate)).isFile()) return candidate;
      } catch {
        // not in this folder
      }
    }
    return null;
  };

  return async (sessionId) => {
    if (sessionId === null || !SESSION_ID_PATTERN.test(sessionId)) return null;
    const cached = found.get(sessionId);
    if (cached !== undefined) {
      if (await stat(cached).then((s) => s.isFile(), () => false)) return cached;
      found.delete(sessionId);
    }
    const missed = missedAt.get(sessionId);
    if (missed !== undefined && now() - missed < missTtlMs) return null;
    const result = await search(sessionId);
    if (result === null) missedAt.set(sessionId, now());
    else {
      missedAt.delete(sessionId);
      found.set(sessionId, result);
    }
    return result;
  };
}
