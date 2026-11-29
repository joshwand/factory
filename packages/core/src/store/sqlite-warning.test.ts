import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { withoutSqliteWarning } from "./sqlite.js";

const SQLITE_TEXT = "SQLite is an experimental feature and might change at any time";

async function collect(emit: () => void): Promise<string[]> {
  const seen: string[] = [];
  const onWarning = (w: Error) => seen.push(`${w.name}: ${w.message}`);
  process.on("warning", onWarning);
  try {
    withoutSqliteWarning(emit);
    await new Promise((resolve) => setImmediate(resolve));
  } finally {
    process.off("warning", onWarning);
  }
  return seen;
}

describe("withoutSqliteWarning", () => {
  it("drops the sqlite ExperimentalWarning and keeps other warnings", async () => {
    const seen = await collect(() => {
      process.emitWarning(SQLITE_TEXT, "ExperimentalWarning");
      process.emitWarning("Foo is an experimental feature", "ExperimentalWarning");
      process.emitWarning("something else", "DeprecationWarning");
    });
    expect(seen).toEqual([
      "ExperimentalWarning: Foo is an experimental feature",
      "DeprecationWarning: something else",
    ]);
  });

  it("restores process.emitWarning afterwards", () => {
    const before = process.emitWarning;
    withoutSqliteWarning(() => undefined);
    expect(process.emitWarning).toBe(before);
  });

  it("prints no sqlite warning on stderr when the store loads it, but still prints others", () => {
    const script = `
      const { DatabaseSync } = await import(${JSON.stringify(new URL("./sqlite.ts", import.meta.url).href)});
      new DatabaseSync(":memory:").close();
      process.emitWarning("other experimental", "ExperimentalWarning");
    `;
    const res = spawnSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" });
    expect(res.stderr).not.toContain("SQLite is an experimental feature");
    expect(res.stderr).toContain("other experimental");
  });
});
