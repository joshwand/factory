import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";

describe("node:sqlite", () => {
  it("runs a query against an in-memory database", () => {
    const db = new DatabaseSync(":memory:");
    db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT)");
    db.prepare("INSERT INTO t (name) VALUES (?)").run("factory");
    const row = db.prepare("SELECT name FROM t WHERE id = 1").get();
    expect(row).toEqual({ name: "factory" });
    db.close();
  });
});
