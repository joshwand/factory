import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StatusPill } from "./StatusPill.js";

const NOW = 10_000_000;

describe("StatusPill", () => {
  it("shows the label, tone class, middle dot and detail, with no ring", () => {
    const html = renderToString(<StatusPill status={{ kind: "ready", since: NOW - 90_000 }} now={NOW} />);
    expect(html).toContain("status-pill status-orange");
    expect(html).toContain("Ready for your review");
    expect(html).toContain("·");
    expect(html).toContain("waiting 1m 30s");
    expect(html).not.toContain("status-ring");
    expect(html).toContain('aria-label="Ready for your review · waiting 1m 30s"');
  });

  it("replaces the dot with an aria-hidden spinning ring for a working run", () => {
    const html = renderToString(<StatusPill status={{ kind: "working", role: "implement", step: 3, startedAt: NOW - 134_000 }} now={NOW} />);
    expect(html).toContain("status-teal");
    expect(html).toContain('<span class="status-ring" aria-hidden="true"></span>');
    expect(html).not.toContain("·</span>");
    expect(html).toContain("implement #3");
    expect(html).toContain("2m 14s");
  });

  it("shows no dot when the kind has no detail", () => {
    const html = renderToString(<StatusPill status={{ kind: "queued" }} now={NOW} />);
    expect(html).toContain("Queued");
    expect(html).not.toContain("status-detail");
    expect(html).not.toContain("·");
  });

  it("renders nothing without a status", () => {
    expect(renderToString(<StatusPill status={undefined} now={NOW} />)).toBe("");
  });
});
