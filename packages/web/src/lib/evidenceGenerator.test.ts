// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
// Dev-time fixture only: the web app never imports core at run time. A change to core's page
// format that the web markers do not follow fails these tests.
import { renderEvidenceMarkdown, type EvidenceMarkdownInput } from "../../../core/src/engine/evidence.js";
import { renderEvidenceHtml } from "./evidence.js";

const input = (over: Partial<EvidenceMarkdownInput> = {}): EvidenceMarkdownInput => ({
  task: { id: "TASK-1", title: "A title" },
  runId: 5,
  projectSlug: "proj",
  diffStat: " a.ts | 3 ++-\n 2 files changed, 10 insertions(+), 4 deletions(-)\n",
  branch: "factory/TASK-1-r1",
  baseSha: "abc",
  gitLog: "abc1234 one\n",
  steps: [{ role: "implement", state: "done", costUsd: 0.5, durationMs: 1000, startedAt: null, endedAt: null }],
  report: undefined,
  verify: "missing",
  results: [],
  capturedFiles: [],
  walkthrough: [
    {
      scenario: "S",
      spec: "spec",
      steps: [
        { step: "1", caption: "board", frame: "shots/one.png" },
        { step: "2", caption: "log", frame: "logs/run.log" },
        { step: "3", caption: "", notObserved: "the toast" },
      ],
    },
  ],
  review: {
    blocking: true,
    markdown: "r",
    fixRounds: 0,
    decisions: [{ severity: "yellow", text: "chose x", requirement: "AC 1: one", context: "ctx" }],
    problems: [{ title: "Broken", severity: "red", group: "wrong or missing", requirements: ["AC 1: one"], expected: "e", actual: "a", comments: "", proposedFix: "f" }],
  },
  ...over,
});

const render = (md: string): Document => new DOMParser().parseFromString(renderEvidenceHtml(md, 7, (p) => `/viewer/${p}`), "text/html");

describe("web layout against the real generator output", () => {
  const doc = render(renderEvidenceMarkdown(input()));

  it("finds problem blocks, dots and figures", () => {
    expect(doc.querySelectorAll(".problem-block").length).toBeGreaterThan(0);
    expect(doc.querySelector(".problem-block")?.getAttribute("data-severity")).toBe("red");
    expect(doc.querySelectorAll("span.sev-dot").length).toBeGreaterThan(3);
    expect(doc.querySelector("figure.walkthrough-frame img")?.getAttribute("src")).toBe("/api/runs/7/evidence/shots/one.png");
    expect(doc.querySelector("td.not-observed")).not.toBeNull();
    expect(doc.querySelector('a[href="/viewer/logs/run.log"]')).not.toBeNull();
  });

  it("keeps every caption under its frame, with the Caption column hidden in all rows", () => {
    const captions = [...doc.querySelectorAll("tbody td.caption-merged")];
    expect(captions).toHaveLength(3);
    expect(doc.querySelector("th.caption-merged")).not.toBeNull();
    expect(doc.querySelector(".frame-caption")?.textContent).toBe("log");
  });

  it("keeps Walkthrough and Coverage outside the closed details", () => {
    for (const h of doc.querySelectorAll("h2")) {
      if (h.textContent === "Walkthrough" || h.textContent === "Coverage") expect(h.closest("details")).toBeNull();
    }
    expect(doc.querySelectorAll("details")).toHaveLength(1);
  });

  it("ignores Problems and Walkthrough headings written inside the collapsed block", () => {
    const md = renderEvidenceMarkdown(input({ walkthrough: [], review: { blocking: false, markdown: "## Problems\n\n🔴 **fake**\n\n## Walkthrough\n\n| A | Frame |\n| - | - |\n| 1 | [x](a.png) |", fixRounds: 0, decisions: [], problems: [] } }));
    const clean = render(md);
    expect(clean.querySelector("details .problem-block, details .sev-dot")).toBeNull();
    expect(clean.querySelector("figure")).toBeNull();
  });
});
