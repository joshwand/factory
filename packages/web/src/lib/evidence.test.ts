// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceFileUrl } from "./api.js";
import { FORBIDDEN_ATTRIBUTES, FORBIDDEN_TAGS, presentEvidenceHtml, renderEvidenceHtml, resolveEvidencePath } from "./evidence.js";

const viewer = (p: string): string => `/viewer/${p}`;
const render = (md: string): string => renderEvidenceHtml(md, 7, viewer);

function parse(html: string): Document {
  return new DOMParser().parseFromString(html, "text/html");
}

describe("renderEvidenceHtml", () => {
  it("sends a relative text artifact link to the in-app viewer", () => {
    const doc = parse(render("[log](./artifacts/a/../test.log)"));
    expect(doc.querySelector("a")?.getAttribute("href")).toBe("/viewer/artifacts/test.log");
  });

  it("sends a relative non-text link to the raw evidence file", () => {
    const doc = parse(render("[shot](artifacts/my%20shot.png) [bin](artifacts/x.bin)"));
    const hrefs = [...doc.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs[1]).toBe(evidenceFileUrl(7, "artifacts/x.bin"));
    expect(hrefs[0]).toBe(evidenceFileUrl(7, "artifacts/my shot.png"));
  });

  it("rewrites a relative image src to the evidence file URL", () => {
    const doc = parse(render("![alt](artifacts/shot.png)"));
    expect(doc.querySelector("img")?.getAttribute("src")).toBe("/api/runs/7/evidence/artifacts/shot.png");
  });

  it("drops a path that escapes the evidence root", () => {
    const doc = parse(render("[x](../secret.txt) ![y](../../etc/passwd.png) [z](/abs/path.txt)"));
    for (const a of doc.querySelectorAll("a")) expect(a.hasAttribute("href")).toBe(false);
    expect(doc.querySelector("img")?.hasAttribute("src")).toBe(false);
  });

  it("removes script tags, event handler attributes and javascript: links", () => {
    const html = render('<script>alert(1)</script><img src="a.png" onerror="alert(2)">\n\n[bad](javascript:alert(3)) [f](file:///etc/passwd) [d](data:text/html,hi)');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("onerror");
    const doc = parse(html);
    for (const a of doc.querySelectorAll("a")) expect(a.hasAttribute("href")).toBe(false);
  });

  it("opens http and https links in a new tab with rel protection and keeps anchors", () => {
    const doc = parse(render("[ext](https://example.com/x) [plain](http://example.com) [top](#section)"));
    const [ext, plain, top] = [...doc.querySelectorAll("a")];
    expect(ext?.getAttribute("href")).toBe("https://example.com/x");
    expect(ext?.getAttribute("target")).toBe("_blank");
    expect(ext?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(plain?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(top?.getAttribute("href")).toBe("#section");
    expect(top?.hasAttribute("target")).toBe(false);
  });

  it("removes forms, media, inline styles and srcset", () => {
    const html = render(
      '<form action="/x"><input name="a"><button>go</button><textarea></textarea><select></select></form>\n\n<video src="v.mp4" poster="p.png"></video><audio src="a.mp3"></audio><map name="m"><area href="x.txt"></map>\n\n<p style="background:url(http://e.x/a)">hi</p><img src="a.png" srcset="http://e.x/b.png 2x"><a href="x.txt" download="y">d</a>',
    );
    for (const tag of FORBIDDEN_TAGS) expect(html).not.toMatch(new RegExp(`<${tag}[\\s>]`));
    for (const attr of FORBIDDEN_ATTRIBUTES) expect(html).not.toMatch(new RegExp(`\\s${attr}=`));
    expect(html).toContain("hi");
  });

  it("keeps relative links to files whose names contain a colon", () => {
    const doc = parse(render("[c](foo:bar.txt) [d](dir/a:b.log) [e](http://e.x/a:b)"));
    const hrefs = [...doc.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/viewer/foo:bar.txt", "/viewer/dir/a:b.log", "http://e.x/a:b"]);
  });

  it("still strips obfuscated javascript links", () => {
    const doc = parse(render('<a href="jav&#x09;ascript:alert(1)">x</a> <a href=" JavaScript:alert(1)">y</a>'));
    for (const a of doc.querySelectorAll("a")) expect(a.hasAttribute("href")).toBe(false);
  });

  it("does not leave its hook installed between calls", () => {
    render("[a](x.txt)");
    const doc = parse(render("[a](x.txt)"));
    expect(doc.querySelector("a")?.getAttribute("href")).toBe("/viewer/x.txt");
  });

  const sample = path.join(homedir(), ".factory/runs/1/evidence/evidence.md");
  it.skipIf(!existsSync(sample))("renders run 1's real evidence.md without scripts and with rewritten artifact links", () => {
    const html = render(readFileSync(sample, "utf8"));
    expect(html).toContain("<h1>");
    expect(html).not.toContain("<script");
    const hrefs = [...parse(html).querySelectorAll("a")].map((a) => a.getAttribute("href") ?? "");
    for (const href of hrefs) expect(href).not.toMatch(/^(\.\/|artifacts\/)/);
  });
});

describe("legacy attributes", () => {
  it("drops background on tables and cite on blockquotes", () => {
    const html = renderEvidenceHtml(
      '<table background="https://evil.example/t.png"><tr><td>x</td></tr></table>\n\n<blockquote cite="intent://x">q</blockquote>',
      1,
      (p) => p,
    );
    expect(html).not.toMatch(/background=/);
    expect(html).not.toMatch(/cite=/);
    expect(html).toContain("<blockquote>");
  });
});

describe("resolveEvidencePath", () => {
  it("normalises dot segments and rejects escapes", () => {
    expect(resolveEvidencePath("./a/./b/../c.txt")).toBe("a/c.txt");
    expect(resolveEvidencePath("a/../../x")).toBeNull();
    expect(resolveEvidencePath("a%2Fb.txt#frag")).toBe("a/b.txt");
    expect(resolveEvidencePath("")).toBeNull();
  });
});

/** Markdown in the shape renderEvidenceMarkdown (packages/core/src/engine/evidence.ts) writes. */
const PAGE = [
  "# TASK-1: A title",
  "",
  "Run 5 \u00b7 proj \u00b7 branch `b` \u00b7 1 commit",
  "",
  "| Correctness | Completeness |",
  "| --- | --- |",
  "| \u{1F534} proxy failures log no cause | \u{1F7E2} all criteria met in full |",
  "",
  "## Problems",
  "",
  "Proposed fixes have not been made. Adopt them in a send-back, or leave them.",
  "",
  "### Wrong or missing",
  "",
  "\u{1F534} **Cause is \u{1F7E2} \\<b\\> lost & hidden** \u00b7 AC 1: one",
  "",
  "- Actual: it fails",
  "- Proposed fix: log it",
  "",
  "\u{1F7E1} **Gap** \u00b7 no requirement",
  "",
  "- Actual: a",
  "",
  "## Decisions the agent made",
  "",
  "Intro.",
  "",
  "- \u{1F7E1} **Chose x** \u00b7 AC 2: two. Context.",
  "- \u{1F7E2} **Chose y** \u00b7 Not asked for.",
  "",
  "## Walkthrough",
  "",
  "### Scenario A",
  "",
  "Spec.",
  "",
  "| Step | Frame | Caption |",
  "| --- | --- | --- |",
  "| 1 | [artifacts/shot one.png](artifacts/shot%20one.png) | The board after launch |",
  "| 2 | [artifacts/run.log](artifacts/run.log) | The log |",
  "| 3 | **Not observed**: the error toast | - |",
  "| 4 | [bad](../x.png) | hostile |",
  "| 5 | [bad](javascript:alert(1)) | hostile js |",
  "",
  "## Coverage",
  "",
  "| Requirement | Status | Method |",
  "| --- | --- | --- |",
  "| AC 1: one | \u{1F7E2} pass | observed |",
  "",
  "<details>",
  "<summary>Details</summary>",
  "",
  "## Factory facts",
  "",
  "| Step | Cost |",
  "| --- | --- |",
  "| implement | $1 |",
  "",
  "</details>",
].join("\n");

describe("evidence page layout", () => {
  const doc = parse(render(PAGE));

  it("wraps leading dots in labelled spans in the scorecard, decisions and coverage", () => {
    const dots = [...doc.querySelectorAll("span.sev-dot")];
    const labels = dots.map((d) => d.getAttribute("aria-label"));
    expect(labels).toContain("blocks the merge");
    expect(labels).toContain("should be settled");
    expect(doc.querySelector("table td span.sev-dot-red")?.textContent).toBe("\u{1F534}");
    expect(doc.querySelectorAll("li span.sev-dot")).toHaveLength(2);
    const coverage = [...doc.querySelectorAll("table")].at(-2)!;
    expect(coverage.querySelector("td span.sev-dot-green")?.getAttribute("role")).toBe("img");
    expect(doc.querySelector("li span.sev-dot-yellow")?.parentElement?.textContent).toContain("Chose x");
  });

  it("wraps each problem and its bullets in a block with an empty reply slot, leaving the intro and group heading outside", () => {
    const blocks = [...doc.querySelectorAll(".problem-block")];
    expect(blocks.map((b) => b.getAttribute("data-severity"))).toEqual(["red", "yellow"]);
    expect(blocks[0]!.querySelectorAll("li")).toHaveLength(2);
    expect(blocks[0]!.querySelector(".problem-reply-slot")?.childNodes).toHaveLength(0);
    expect(blocks[0]!.lastElementChild?.className).toBe("problem-reply-slot");
    expect(doc.querySelector("h3")?.closest(".problem-block")).toBeNull();
    expect(doc.body.textContent).toContain("Proposed fixes have not been made");
    expect(doc.querySelector("p")?.closest(".problem-block")).toBeNull();
  });

  it("does not turn a dot or HTML inside a title into a dot span or markup", () => {
    const title = doc.querySelector(".problem-block strong")!;
    expect(title.querySelector("span.sev-dot")).toBeNull();
    expect(title.textContent).toContain("\u{1F7E2}");
    expect(title.querySelector("b")).toBeNull();
    expect(title.textContent).toContain("& hidden");
  });

  it("turns an image frame into a figure with a full-size link, an image and a caption", () => {
    const figure = doc.querySelector("figure.walkthrough-frame")!;
    const url = "/api/runs/7/evidence/artifacts/shot%20one.png";
    expect(figure.querySelector("a")?.getAttribute("href")).toBe(url);
    expect(figure.querySelector("a")?.getAttribute("target")).toBe("_blank");
    expect(figure.querySelector("a")?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(figure.querySelector("img")?.getAttribute("src")).toBe(url);
    expect(figure.querySelector("img")?.getAttribute("alt")).toBe("The board after launch");
    expect(figure.querySelector("figcaption")?.textContent).toBe("The board after launch");
    expect(doc.querySelectorAll("figure.walkthrough-frame")).toHaveLength(1);
  });

  it("keeps a text frame as a viewer link and a Not observed step as text", () => {
    expect(doc.querySelector('a[href="/viewer/artifacts/run.log"]')).not.toBeNull();
    const cell = doc.querySelector("td.not-observed")!;
    expect(cell.textContent).toBe("Not observed: the error toast");
    expect(cell.querySelector("a, img")).toBeNull();
  });

  it("gives a hostile frame target no href or src", () => {
    const rows = [...doc.querySelectorAll("tbody tr")].filter((r) => r.textContent?.includes("hostile"));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.querySelector("a")?.hasAttribute("href")).toBe(false);
      expect(row.querySelector("img")).toBeNull();
    }
  });

  it("keeps Walkthrough and Coverage outside the closed details, and the one details after them", () => {
    expect(doc.querySelectorAll("details")).toHaveLength(1);
    expect(doc.querySelector("details")?.hasAttribute("open")).toBe(false);
    expect(doc.querySelector("figure")?.closest("details")).toBeNull();
    const coverage = [...doc.querySelectorAll("h2")].find((h) => h.textContent === "Coverage")!;
    expect(coverage.closest("details")).toBeNull();
    expect(doc.querySelector("details")?.textContent).toContain("implement");
  });

  it("shapes a clean run with no Problems heading, keeping Walkthrough and Coverage open", () => {
    const clean = parse(render(PAGE.slice(0, PAGE.indexOf("## Problems")) + PAGE.slice(PAGE.indexOf("## Walkthrough"))));
    expect(clean.querySelector(".problem-block")).toBeNull();
    expect(clean.querySelector("figure.walkthrough-frame")).not.toBeNull();
    expect(clean.querySelector("td span.sev-dot-red")).not.toBeNull();
    for (const h of clean.querySelectorAll("h2")) if (h.textContent !== "Factory facts") expect(h.closest("details")).toBeNull();
  });
});

describe("evidence page layout with statement ids", () => {
  const md = [
    "# TASK-1: t",
    "",
    "## Problems",
    "",
    "### Wrong or missing",
    "",
    "\u{1F534} **Broke the build** `s12` `s30` \u00b7 AC 1: one",
    "",
    "- Actual: it fails",
    "- Proposed fix: fix it",
    "",
    "## Decisions the agent made",
    "",
    "- \u{1F7E1} **Chose x** `s5` \u00b7 Not asked for.",
    "",
    "## Coverage",
    "",
    "| Requirement | Status | Method | Proof | Review |",
    "| --- | --- | --- | --- | --- |",
    "| AC 1: one `s1` | \u{1F7E2} pass | test | - | - |",
    "",
  ].join("\n");
  const doc = parse(render(md));

  it("still wraps the problem in a block with a reply slot and shows its ids in the title line", () => {
    const block = doc.querySelector(".problem-block")!;
    expect(block.getAttribute("data-severity")).toBe("red");
    expect(block.querySelector(".problem-reply-slot")).not.toBeNull();
    expect([...block.querySelectorAll("code")].map((c) => c.textContent)).toEqual(["s12", "s30"]);
  });

  it("still gives the decision and coverage dots their spans", () => {
    expect(doc.querySelectorAll("li span.sev-dot")).toHaveLength(1);
    expect(doc.querySelector("table td span.sev-dot-green")).not.toBeNull();
    expect(doc.querySelector("table td")?.textContent).toContain("s1");
  });
});

describe("evidence page layout fails open", () => {
  const noLayout = (html: string): void => {
    const doc = parse(html);
    expect(doc.querySelector(".problem-block, .sev-dot, figure, .not-observed, .caption-merged")).toBeNull();
  };

  it("leaves renamed headings and old-format markdown as plain markdown", () => {
    const renamed = PAGE.replace("## Problems", "## Issues").replace("## Walkthrough", "## Tour").replace("## Coverage", "## Matrix").replace("## Decisions the agent made", "## Choices");
    const html = render(renamed.replace(/[\u{1F534}\u{1F7E1}\u{1F7E2}]/gu, ""));
    noLayout(html);
    expect(parse(html).querySelectorAll("table").length).toBeGreaterThan(2);
    expect(html).toContain("Cause is");
  });

  it("returns unmatched HTML unchanged", () => {
    const html = "<h1>T</h1><p>text</p><ul><li>a</li></ul>";
    expect(presentEvidenceHtml(html, 1)).toBe(html);
    expect(presentEvidenceHtml("", 1)).toBe("");
  });

  it("does not rewrite a table with no Frame column", () => {
    noLayout(render("## Walkthrough\n\n| Step | Shot |\n| --- | --- |\n| 1 | [a](a.png) |"));
  });

  it("does not build a figure from an external image link", () => {
    noLayout(render("## Walkthrough\n\n| Step | Frame | Caption |\n| --- | --- | --- |\n| 1 | [a](https://example.com/a.png) | c |"));
  });
});
