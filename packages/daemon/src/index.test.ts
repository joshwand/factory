import { describe, expect, it } from "vitest";
import { describeDaemon } from "./index.js";

describe("daemon", () => {
  it("resolves the core workspace dependency", () => {
    expect(describeDaemon()).toBe("@factory/daemon using @factory/core");
  });
});
