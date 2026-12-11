import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { run } from "../lib/fixtures.js";
import { RunsView } from "./RunsView.js";

const html = (state: string) => renderToString(<RunsView runs={[run({ state })]} project={undefined} now={1_000} />);

describe("RunsView state chip", () => {
  it("uses the active chip for a working run", () => {
    expect(html("verify")).toContain("chip-active");
  });

  it("uses the blue chip for a queued run", () => {
    expect(html("queued")).toContain("chip-run");
  });

  it("uses the needs-you chip for a blocked run", () => {
    expect(html("blocked")).toContain("chip-needs-you");
  });

  it("uses the done chip for a finished run", () => {
    expect(html("done")).toContain("chip-done");
  });
});
