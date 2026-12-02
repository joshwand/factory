import { chmod, readFile, readdir, stat, writeFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { makeTempHome, removeDir } from "../test-helpers.js";
import { SESSION_SECRET_BYTES, SESSION_SECRET_FILENAME, SessionSecretError, loadOrCreateSessionSecret, sessionSecretPath } from "./session-secret.js";

let home: string;
beforeEach(async () => {
  home = await makeTempHome();
});
afterEach(async () => {
  await removeDir(home);
});

describe("loadOrCreateSessionSecret", () => {
  it("creates a 32-byte base64url secret with mode 0600 and reuses it", async () => {
    const first = await loadOrCreateSessionSecret(home);
    expect(Buffer.from(first, "base64url")).toHaveLength(SESSION_SECRET_BYTES);
    expect((await stat(sessionSecretPath(home))).mode & 0o777).toBe(0o600);
    expect((await readFile(sessionSecretPath(home), "utf8")).trim()).toBe(first);
    expect(await loadOrCreateSessionSecret(home)).toBe(first);
  });

  it("leaves no temporary file behind, and of concurrent creators all get the same secret", async () => {
    const secrets = await Promise.all([1, 2, 3, 4].map(() => loadOrCreateSessionSecret(home)));
    expect(new Set(secrets).size).toBe(1);
    expect((await readFile(sessionSecretPath(home), "utf8")).trim()).toBe(secrets[0]);
    expect(await readdir(home)).toEqual([SESSION_SECRET_FILENAME]);
  });

  it("refuses a file readable by group or other instead of replacing it", async () => {
    const secret = await loadOrCreateSessionSecret(home);
    await chmod(sessionSecretPath(home), 0o644);
    await expect(loadOrCreateSessionSecret(home)).rejects.toThrow(SessionSecretError);
    await expect(loadOrCreateSessionSecret(home)).rejects.toThrow(/mode 644.*chmod 600/);
    expect((await readFile(sessionSecretPath(home), "utf8")).trim()).toBe(secret);
  });

  it("refuses an empty or malformed file", async () => {
    await writeFile(sessionSecretPath(home), "", { mode: 0o600 });
    await expect(loadOrCreateSessionSecret(home)).rejects.toThrow(/is empty/);
    await writeFile(sessionSecretPath(home), "short\n", { mode: 0o600 });
    await expect(loadOrCreateSessionSecret(home)).rejects.toThrow(/does not hold a 32-byte base64url secret/);
  });

  it("refuses an unreadable file", async () => {
    await loadOrCreateSessionSecret(home);
    await chmod(sessionSecretPath(home), 0o000);
    try {
      await expect(loadOrCreateSessionSecret(home)).rejects.toThrow(/could not read/);
    } finally {
      await chmod(sessionSecretPath(home), 0o600);
    }
  });
});
