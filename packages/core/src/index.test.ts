import { describe, expect, it } from "vitest";
import { CORE_NAME } from "./index.js";

describe("core", () => {
  it("exports its name", () => {
    expect(CORE_NAME).toBe("@factory/core");
  });
});
