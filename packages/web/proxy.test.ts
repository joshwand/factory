import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { apiProxy, devProxy, readDaemonInfo } from "./proxy.js";

describe("dev proxy", () => {
  it("reads port and token from factoryd.json under FACTORY_HOME", () => {
    const home = mkdtempSync(join(tmpdir(), "factory-web-"));
    writeFileSync(join(home, "factoryd.json"), JSON.stringify({ pid: 1, port: 4321, token: "secret" }));
    expect(readDaemonInfo({ FACTORY_HOME: home })).toEqual({ port: 4321, token: "secret" });
    const proxy = devProxy({ FACTORY_HOME: home });
    expect(proxy["/api"]?.headers).toEqual({
      Authorization: "Bearer secret",
      Host: "127.0.0.1:4321",
      Origin: "http://127.0.0.1:4321",
    });
  });

  it("is off when factoryd.json is missing", () => {
    const home = mkdtempSync(join(tmpdir(), "factory-web-"));
    expect(devProxy({ FACTORY_HOME: home })).toEqual({});
  });

  it("targets the daemon's loopback address", () => {
    expect(apiProxy({ port: 1, token: "t" })["/api"]?.target).toBe("http://127.0.0.1:1");
  });
});
