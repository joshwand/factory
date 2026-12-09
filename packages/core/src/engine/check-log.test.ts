import { mkdir, mkdtemp, readFile, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parseCheckLog, readCheckLog, saveCheck, SaveCheckError } from "./check-log.js";

let dir: string;
let work: string;
let evidence: string;

beforeEach(async () => {
  dir = await realpath(await mkdtemp(join(tmpdir(), "factory-check-log-")));
  work = join(dir, "work");
  evidence = join(dir, "evidence");
  await mkdir(work);
  await mkdir(evidence);
});

afterEach(() => rm(dir, { recursive: true, force: true }));

describe("saveCheck", () => {
  it("writes the command first and the exit code last around the output", async () => {
    const result = await saveCheck("echo hello", "out.log", { cwd: work, evidenceDir: evidence });
    expect(result).toMatchObject({ exitCode: 0, log: "out.log" });
    const text = await readFile(join(evidence, "out.log"), "utf8");
    expect(text.startsWith("$ echo hello\nhello\n")).toBe(true);
    expect(await readCheckLog(join(evidence, "out.log"))).toEqual({ command: "echo hello", exitCode: 0 });
  });

  it("records the command and exit code of a command that prints nothing", async () => {
    await saveCheck("true", "typecheck.log", { cwd: work, evidenceDir: evidence });
    const text = await readFile(join(evidence, "typecheck.log"), "utf8");
    expect(text.length).toBeGreaterThan(0);
    expect(await readCheckLog(join(evidence, "typecheck.log"))).toEqual({ command: "true", exitCode: 0 });
  });

  it("records a non-zero exit code and runs in the given directory", async () => {
    const result = await saveCheck("pwd; exit 3", "fail.log", { cwd: work, evidenceDir: evidence });
    expect(result.exitCode).toBe(3);
    const text = await readFile(join(evidence, "fail.log"), "utf8");
    expect(text).toContain(work);
    expect(parseCheckLog(text)).toEqual({ command: "pwd; exit 3", exitCode: 3 });
  });

  it("records a timeout", async () => {
    const result = await saveCheck("sleep 5", "slow.log", { cwd: work, evidenceDir: evidence, timeoutMs: 100 });
    expect(result.timedOut).toBe(true);
    expect(await readFile(join(evidence, "slow.log"), "utf8")).toContain("(timed out)");
  });

  it.each([
    ["an absolute path", "/tmp/x.log"],
    ["a path that leaves the folder", "../x.log"],
    ["the name factory reserves for evidence.md", "evidence.md"],
    ["a name under factory/", "factory/x.log"],
  ])("refuses %s", async (_label, name) => {
    await expect(saveCheck("true", name, { cwd: work, evidenceDir: evidence })).rejects.toBeInstanceOf(SaveCheckError);
  });

  it("enforces a required log prefix and refuses an existing file when asked", async () => {
    await expect(saveCheck("true", "tests.log", { cwd: work, evidenceDir: evidence, logPrefix: "base-" })).rejects.toBeInstanceOf(SaveCheckError);
    await saveCheck("true", "base-a.log", { cwd: work, evidenceDir: evidence, logPrefix: "base-", refuseExisting: true });
    await expect(saveCheck("true", "base-a.log", { cwd: work, evidenceDir: evidence, refuseExisting: true })).rejects.toBeInstanceOf(SaveCheckError);
  });

  it("runs a command with spaces and quotes", async () => {
    const result = await saveCheck("echo 'a  b' \"c\"", "q.log", { cwd: work, evidenceDir: evidence });
    expect(result.exitCode).toBe(0);
    expect(await readFile(join(evidence, "q.log"), "utf8")).toContain("a  b c");
  });

  it("refuses to write through a symlink", async () => {
    await writeFile(join(dir, "target"), "keep");
    await symlink(join(dir, "target"), join(evidence, "link.log"));
    await expect(saveCheck("true", "link.log", { cwd: work, evidenceDir: evidence })).rejects.toBeInstanceOf(SaveCheckError);
    expect(await readFile(join(dir, "target"), "utf8")).toBe("keep");
  });
});

describe("parseCheckLog", () => {
  it("returns nothing for an empty log", () => {
    expect(parseCheckLog("")).toBeUndefined();
  });

  it("returns nothing for a log with a command but no exit code", () => {
    expect(parseCheckLog("$ tsc\nerror TS1\n")).toBeUndefined();
  });

  it("reads an exit code that was never reported as null", () => {
    expect(parseCheckLog("$ x\n\n[exit code: none (aborted)] [duration: 1 ms]\n")).toEqual({ command: "x", exitCode: null });
  });
});

describe("the save_check tool", () => {
  it("is on the factory server only when save options are given", async () => {
    const { createQuestionCollector } = await import("./operator-question.js");
    const names = (c: ReturnType<typeof createQuestionCollector>): string[] =>
      Object.values(c.mcpServers).flatMap((s) => Object.keys((s as unknown as { instance: { _registeredTools: Record<string, unknown> } }).instance._registeredTools));
    expect(names(createQuestionCollector())).toEqual(["ask_operator"]);
    const withTool = createQuestionCollector({ cwd: work, evidenceDir: evidence });
    expect(names(withTool).sort()).toEqual(["ask_operator", "save_check"]);
  });
});
