// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { scanToc, slugify } from "./toc.js";

function page(html: string): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
}

describe("slugify", () => {
  it("makes a lowercase dashed slug", () => {
    expect(slugify("Definition of done!")).toBe("definition-of-done");
  });
});

describe("scanToc", () => {
  it("lists the first heading of each section in page order and gives it an id", () => {
    const root = page(`<section class="task-section"><h3>Run</h3></section><section class="task-section"><h3>Description</h3><h3>Other</h3></section>`);
    const entries = scanToc(root);
    expect(entries.map((e) => e.label)).toEqual(["Run", "Description"]);
    expect(entries.map((e) => root.querySelector(`#${e.id}`)?.textContent)).toEqual(["Run", "Description"]);
  });
  it("skips sections without a heading and nests rendered-document headings under their section", () => {
    const root = page(`<section class="task-section"></section><section class="task-section"><h3>Evidence</h3><div class="evidence-markdown"><h2>Scorecard</h2><h3>Detail</h3><h2>Problems</h2></div></section>`);
    expect(scanToc(root).map((e) => [e.label, e.depth])).toEqual([["Evidence", 0], ["Scorecard", 1], ["Problems", 1]]);
  });
  it("uses the shallowest heading level of a rendered document", () => {
    const root = page(`<section class="task-section"><h3>Evidence</h3><div class="evidence-markdown"><h1>Page title</h1><h2>Sub</h2></div></section>`);
    expect(scanToc(root).map((e) => e.label)).toEqual(["Evidence", "Page title"]);
  });
  it("keeps existing ids and makes generated ids unique", () => {
    const root = page(`<section class="task-section"><h3 id="mine">Steps</h3></section><section class="task-section"><h3>Steps</h3></section><section class="task-section"><h3>Steps</h3></section>`);
    const ids = scanToc(root).map((e) => e.id);
    expect(ids[0]).toBe("mine");
    expect(new Set(ids).size).toBe(3);
  });
  it("lists the artifact view's section once although the viewer adds a second heading", () => {
    const root = page(`<section class="task-section"><h3>Artifact</h3><h3 id="artifact-title">notes/plan.md</h3><pre>text</pre></section>`);
    expect(scanToc(root).map((e) => [e.label, e.id.startsWith("toc-") || e.id === "artifact-title"])).toEqual([["Artifact", true]]);
  });
  it("gives a replaced document the same ids when its headings are rendered again", () => {
    const root = page(`<section class="task-section"><h3>Evidence</h3><div class="evidence-markdown"><h2>Scorecard</h2><h2>Problems</h2></div></section>`);
    const first = scanToc(root).map((e) => e.id);
    root.querySelector(".evidence-markdown")!.innerHTML = "<h2>Scorecard</h2><h2>Problems</h2>";
    expect(scanToc(root).map((e) => e.id)).toEqual(first);
  });
  it("is empty for a page without sections", () => {
    expect(scanToc(page("<p>Loading</p>"))).toEqual([]);
  });
});
