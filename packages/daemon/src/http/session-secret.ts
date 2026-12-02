import { randomBytes, randomUUID } from "node:crypto";
import { link, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";

/** Holds the browser session secret; it outlives factoryd restarts, unlike the per-start API token. */
export const SESSION_SECRET_FILENAME = "session-secret";
export const SESSION_SECRET_BYTES = 32;
/** Owner read and write only. */
export const SESSION_SECRET_FILE_MODE = 0o600;
/** Permission bits for group and other; any of them set means the file is readable beyond its owner. */
const GROUP_OTHER_PERMISSION_BITS = 0o077;
const PERMISSION_BITS = 0o777;
/** base64url of SESSION_SECRET_BYTES bytes, without padding. */
const SESSION_SECRET_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export class SessionSecretError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SessionSecretError";
  }
}

export function sessionSecretPath(home: string): string {
  return path.join(home, SESSION_SECRET_FILENAME);
}

/**
 * Returns the session secret from FACTORY_HOME/session-secret, creating it when absent:
 * the secret goes to a temporary sibling with mode 0600, which is then hard-linked into
 * place (link fails when the target exists, so of two creators only one wins, and a crash
 * cannot leave a partly written session-secret) and removed. An existing file that is readable by group or other,
 * unreadable, empty or malformed is refused with SessionSecretError rather than replaced,
 * so a permissions problem is never papered over.
 */
export async function loadOrCreateSessionSecret(home: string): Promise<string> {
  const file = sessionSecretPath(home);
  const fresh = randomBytes(SESSION_SECRET_BYTES).toString("base64url");
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temp, `${fresh}\n`, { flag: "wx", mode: SESSION_SECRET_FILE_MODE });
    await link(temp, file);
    return fresh;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== "EEXIST") {
      throw new SessionSecretError(`could not create ${file}: ${(err as Error).message}`);
    }
  } finally {
    await rm(temp, { force: true });
  }

  const removeHint = `fix it or delete it (deleting signs every browser out) and start factoryd again`;
  let mode: number;
  let text: string;
  try {
    mode = (await stat(file)).mode & PERMISSION_BITS;
    text = await readFile(file, "utf8");
  } catch (err) {
    throw new SessionSecretError(`could not read ${file}: ${(err as Error).message}; ${removeHint}`);
  }
  if ((mode & GROUP_OTHER_PERMISSION_BITS) !== 0) {
    throw new SessionSecretError(
      `${file} has mode ${mode.toString(8)}, readable beyond its owner; run chmod 600 on it, or delete it (deleting signs every browser out), and start factoryd again`,
    );
  }
  const secret = text.trim();
  if (secret.length === 0) throw new SessionSecretError(`${file} is empty; ${removeHint}`);
  if (!SESSION_SECRET_PATTERN.test(secret)) {
    throw new SessionSecretError(`${file} does not hold a ${SESSION_SECRET_BYTES}-byte base64url secret; ${removeHint}`);
  }
  return secret;
}
