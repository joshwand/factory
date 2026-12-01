// @vitest-environment jsdom
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { evidenceFileUrl } from "./api.js";
import { FORBIDDEN_ATTRIBUTES, FORBIDDEN_TAGS, renderEvidenceHtml, resolveEvidencePath } from "./evidence.js";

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
