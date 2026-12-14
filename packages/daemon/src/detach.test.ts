import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DETACHED_ENV_VAR,
  DETACHED_ENV_VALUE,
  DetachError,
  READY_CHECK_REQUEST_TIMEOUT_MS,
  detachedEnv,
  detachedOutPath,
  takeDetachedMarker,
  spawnDetachedCli,
  startDetached,
} from "./detach.js";
import { InstanceAlreadyRunningError, isLiveInstance, readInstance, writeInstanceAtomic } from "./instance.js";
import {
  FIXTURE_FACTORYD,
  TEST_POLL_MS,
  TEST_STARTUP_TIMEOUT_MS,
  detachedPids,
  killDetached,
  killSpawned,
  makeTempHome,
  removeDir,
  spawnIdle,
  startFixture,
  waitUntilGone,
} from "./test-helpers.js";

let home: string;
beforeEach(async () => {
  home = await makeTempHome();
});
afterEach(async () => {
  killDetached();
  await killSpawned();
  await removeDir(home);
});

describe("startDetached", () => {
  it("starts a detached factoryd, returns once it answers, and leaves it running", async () => {
    const env: NodeJS.ProcessEnv = { ...process.env, FIXTURE_VERSION: "v1" };
    delete env.ASDF_NODEJS_VERSION;
    const result = await startDetached({ home, cliPath: FIXTURE_FACTORYD, env, pollMs: TEST_POLL_MS });
    detachedPids.add(result.pid);
    expect(result).toEqual({ pid: expect.any(Number), version: "v1", port: expect.any(Number) });
    expect(result.pid).not.toBe(process.pid);
    expect(await readInstance(home)).toMatchObject({ pid: result.pid, version: "v1", port: result.port });
    expect(await isLiveInstance((await readInstance(home))!)).toBe(true);
    const out = await readFile(detachedOutPath(home), "utf8");
    expect(out).toContain(`fixture factoryd pid=${result.pid} detached=${DETACHED_ENV_VALUE} asdf=${process.versions.node}`);
  });

  it("appends to the out file across starts", async () => {
    const first = await startFixture(home, "v1");
    process.kill(first.pid, "SIGTERM");
    await waitUntilGone(first.pid);
    const second = await startFixture(home, "v2");
    const out = await readFile(detachedOutPath(home), "utf8");
    expect(out).toContain(`pid=${first.pid}`);
    expect(out).toContain(`pid=${second.pid}`);
  });

  it("refuses without spawning while a live factoryd holds the home", async () => {
    const live = await spawnIdle("factoryd");
    await writeInstanceAtomic(home, { pid: live.pid as number, version: "old", startedAt: "2026-01-01T00:00:00Z" });
    const spawnFn = vi.fn();
    await expect(startDetached({ home, cliPath: FIXTURE_FACTORYD, spawnFn })).rejects.toBeInstanceOf(InstanceAlreadyRunningError);
    expect(spawnFn).not.toHaveBeenCalled();
  });

  it("fails with the out file's last lines when the child exits first", async () => {
    const attempt = startDetached({
      home,
      cliPath: FIXTURE_FACTORYD,
      env: { ...process.env, FIXTURE_MODE: "exit" },
      pollMs: TEST_POLL_MS,
      startupTimeoutMs: TEST_STARTUP_TIMEOUT_MS,
    });
    await expect(attempt).rejects.toBeInstanceOf(DetachError);
    await expect(attempt).rejects.toThrow(/exited before it was ready \(exit code 3\)[\s\S]*factoryd\.out[\s\S]*fixture failing on purpose/);
  });

  it("does not hang on a child that accepts connections but never answers", async () => {
    const started = Date.now();
    const attempt = startDetached({
      home,
      cliPath: FIXTURE_FACTORYD,
      env: { ...process.env, FIXTURE_MODE: "mute" },
      pollMs: TEST_POLL_MS,
      startupTimeoutMs: 500,
    });
    await expect(attempt).rejects.toThrow(/did not answer on its port within 0\.5 s; sent it SIGTERM/);
    expect(Date.now() - started).toBeLessThan(READY_CHECK_REQUEST_TIMEOUT_MS);
    const pid = (await readInstance(home))?.pid;
    if (pid !== undefined) {
      detachedPids.add(pid);
      await waitUntilGone(pid);
    }
  });

  it("fails after the startup timeout and sends the child SIGTERM", async () => {
    const attempt = startDetached({
      home,
      cliPath: FIXTURE_FACTORYD,
      env: { ...process.env, FIXTURE_MODE: "hang" },
      pollMs: TEST_POLL_MS,
      startupTimeoutMs: 500,
    });
    await expect(attempt).rejects.toThrow(/did not answer on its port within 0\.5 s; sent it SIGTERM/);
    const pid = (await readInstance(home))?.pid;
    if (pid !== undefined) {
      detachedPids.add(pid);
      await waitUntilGone(pid);
    }
  });
});

describe("detached environment", () => {
  it("marks the child detached; the child takes the marker out of its env so its own children never see it", () => {
    const env = detachedEnv({ ...process.env, PATH: process.env.PATH }, "/h");
    expect(env).toMatchObject({ FACTORY_HOME: "/h", [DETACHED_ENV_VAR]: DETACHED_ENV_VALUE });
    expect(takeDetachedMarker(env)).toBe(true);
    expect(env).not.toHaveProperty(DETACHED_ENV_VAR);
    const seen = spawnSync(process.execPath, ["-e", `process.stdout.write(String(process.env.${DETACHED_ENV_VAR}))`], {
      env,
      encoding: "utf8",
    });
    expect(seen.stdout).toBe("undefined");
    expect(takeDetachedMarker({})).toBe(false);
  });

  it("keeps ASDF_NODEJS_VERSION when set and fills in the running node version otherwise", () => {
    expect(detachedEnv({ ASDF_NODEJS_VERSION: "24.0.0" }, "/h").ASDF_NODEJS_VERSION).toBe("24.0.0");
    expect(detachedEnv({}, "/h").ASDF_NODEJS_VERSION).toBe(process.versions.node);
  });
});

describe("spawnDetachedCli", () => {
  it("spawns node with the cli path and args, detached, with the detached environment, and unrefs the child", async () => {
    const unref = vi.fn();
    const spawnFn = vi.fn().mockReturnValue({ unref });
    await spawnDetachedCli({ home, cliPath: "/x/cli.js", execPath: "/n/node", env: {}, args: ["restart", "--wait-timeout", "30s"], spawnFn });
    expect(spawnFn).toHaveBeenCalledTimes(1);
    const [command, args, options] = spawnFn.mock.calls[0]!;
    expect(command).toBe("/n/node");
    expect(args).toEqual(["/x/cli.js", "restart", "--wait-timeout", "30s"]);
    expect(options.detached).toBe(true);
    expect(options.env).toMatchObject({ FACTORY_HOME: home, [DETACHED_ENV_VAR]: DETACHED_ENV_VALUE });
    expect(unref).toHaveBeenCalled();
  });
});
