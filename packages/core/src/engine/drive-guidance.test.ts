import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { checkDriveGuidance } from "./drive-guidance.js";

let repo: string;

beforeEach(async () => {
  repo = await mkdtemp(join(tmpdir(), "factory-guidance-"));
});

afterEach(() => rm(repo, { recursive: true, force: true }));

describe("checkDriveGuidance", () => {
  it("reports what is missing for an empty repo", async () => {
    const result = await checkDriveGuidance(repo, undefined);
    expect(result).toMatchObject({ found: false });
    expect(result.found === false && result.missing).toContain(".claude/skills");
    expect(result.found === false && result.missing).toContain("CLAUDE.md or AGENTS.md");
    expect(result.found === false && result.missing).toContain("verify.app.instructions");
  });

  it("finds instructions in the project config", async () => {
    expect(await checkDriveGuidance(repo, "Open the app")).toEqual({ found: true, source: "verify.app.instructions in the project config" });
  });

  it("ignores blank config instructions", async () => {
    expect(await checkDriveGuidance(repo, "  \n")).toMatchObject({ found: false });
  });

  it("finds a skill with a SKILL.md", async () => {
    await mkdir(join(repo, ".claude", "skills", "verify-app"), { recursive: true });
    await writeFile(join(repo, ".claude", "skills", "verify-app", "SKILL.md"), "---\nname: verify-app\n---\nRun it.\n");
    expect(await checkDriveGuidance(repo, undefined)).toEqual({ found: true, source: ".claude/skills/verify-app/SKILL.md" });
  });

  it("ignores a skill folder with no SKILL.md or an empty one", async () => {
    await mkdir(join(repo, ".claude", "skills", "empty"), { recursive: true });
    await writeFile(join(repo, ".claude", "skills", "empty", "SKILL.md"), "\n");
    await mkdir(join(repo, ".claude", "skills", "bare"), { recursive: true });
    expect(await checkDriveGuidance(repo, undefined)).toMatchObject({ found: false });
  });

  it.each(["CLAUDE.md", "AGENTS.md"])("finds a non-empty %s", async (file) => {
    await writeFile(join(repo, file), "Start with pnpm dev.\n");
    expect(await checkDriveGuidance(repo, undefined)).toEqual({ found: true, source: file });
  });

  it("ignores an empty CLAUDE.md", async () => {
    await writeFile(join(repo, "CLAUDE.md"), "  \n\n");
    expect(await checkDriveGuidance(repo, undefined)).toMatchObject({ found: false });
  });

  it("ignores a CLAUDE.md that is a folder", async () => {
    await mkdir(join(repo, "CLAUDE.md"));
    expect(await checkDriveGuidance(repo, undefined)).toMatchObject({ found: false });
  });
});
