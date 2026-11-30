import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { apiProxy, decideProxyRequest, devProxy, readDaemonInfo, tryReadDaemonInfo } from "./proxy.js";

describe("dev proxy", () => {
  it("reads port and token from factoryd.json under FACTORY_HOME", () => {
    const home = mkdtempSync(join(tmpdir(), "factory-web-"));
    writeFileSync(join(home, "factoryd.json"), JSON.stringify({ pid: 1, port: 4321, token: "secret" }));
    expect(readDaemonInfo({ FACTORY_HOME: home })).toEqual({ port: 4321, token: "secret" });
    const proxy = devProxy({ FACTORY_HOME: home });
    expect(proxy["/api"]?.target).toBe("http://127.0.0.1:4321");
  });

  it("is off when factoryd.json is missing", () => {
    const home = mkdtempSync(join(tmpdir(), "factory-web-"));
    expect(devProxy({ FACTORY_HOME: home })).toEqual({});
  });

  it("targets the daemon's loopback address", () => {
    expect(apiProxy({ port: 1, token: "t" })["/api"]?.target).toBe("http://127.0.0.1:1");
  });
});

describe("proxy request decisions", () => {
  const info = { port: 4321, token: "secret" };
  const headers = { Authorization: "Bearer secret", Host: "127.0.0.1:4321", Origin: "http://127.0.0.1:4321" };

  it("forwards with the daemon's headers when Origin is absent or the dev server's own", () => {
    expect(decideProxyRequest({ origin: undefined, requestHost: "localhost:5173", info })).toEqual({ action: "forward", headers });
    expect(decideProxyRequest({ origin: "http://localhost:5173", requestHost: "localhost:5173", info })).toEqual({
      action: "forward",
      headers,
    });
  });

  it("answers 403 for any other Origin without forwarding", () => {
    expect(decideProxyRequest({ origin: "http://evil.example", requestHost: "localhost:5173", info })).toMatchObject({
      action: "reject",
      status: 403,
    });
  });

  it("answers 502 with a message when factoryd.json is missing or unreadable", () => {
    expect(decideProxyRequest({ origin: undefined, requestHost: "h", info: undefined })).toMatchObject({ status: 502 });
    const bad = decideProxyRequest({ origin: undefined, requestHost: "h", info: new Error("Unexpected end of JSON") });
    expect(bad).toMatchObject({ action: "reject", status: 502 });
    expect((bad as { message: string }).message).toContain("Unexpected end of JSON");
  });

  it("returns a parse error for a half-written factoryd.json instead of throwing", () => {
    const home = mkdtempSync(join(tmpdir(), "factory-web-"));
    writeFileSync(join(home, "factoryd.json"), '{"port": 43');
    expect(tryReadDaemonInfo({ FACTORY_HOME: home })).toBeInstanceOf(Error);
  });

  it("reads the token per request and warns once when the port changed", () => {
    let current: { port: number; token: string } = { port: 1, token: "old" };
    const warnings: string[] = [];
    const bypass = apiProxy({ port: 1, token: "old" }, () => current, (m) => warnings.push(m))["/api"]!.bypass!;
    const req = () => ({ headers: { host: "localhost:5173" } as Record<string, string>, url: "/api/x" });
    const first = req();
    expect(bypass(first as never, {} as never, {} as never)).toBeUndefined();
    expect(first.headers.authorization).toBe("Bearer old");
    current = { port: 2, token: "new" };
    const second = req();
    bypass(second as never, {} as never, {} as never);
    bypass(req() as never, {} as never, {} as never);
    expect(second.headers.authorization).toBe("Bearer new");
    expect(warnings).toHaveLength(1);
  });
});
