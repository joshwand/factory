// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderPlanHtml } from "./planMarkdown.js";

describe("renderPlanHtml", () => {
  it("renders an empty string as empty output", () => {
    expect(renderPlanHtml("")).toBe("");
  });

  it("renders plain text as one paragraph", () => {
    expect(renderPlanHtml("just some words").trim()).toBe("<p>just some words</p>");
  });

  it("turns single newlines into line breaks", () => {
    expect(renderPlanHtml("line one\nline two")).toContain("line one<br>line two");
  });

  it("shows raw HTML as text", () => {
    const html = renderPlanHtml("use <b>a.ts</b> here");
    expect(html).toContain("&lt;b&gt;a.ts&lt;/b&gt;");
    expect(html).not.toContain("<b>");
  });

  it("gives http links a safe rel and target and drops javascript hrefs", () => {
    const html = renderPlanHtml("[a](https://example.com) [b](javascript:alert(1))");
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain('target="_blank"');
    expect(html).not.toContain("javascript:");
  });

  it("drops image sources", () => {
    expect(renderPlanHtml("![x](https://example.com/a.png)")).not.toContain("src=");
  });
});
