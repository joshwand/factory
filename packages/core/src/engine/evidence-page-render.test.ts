import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { renderEvidenceMarkdown, type EvidenceMarkdownInput } from "./evidence.js";
import type { PageResult } from "./evidence-page.js";
import { run37BaseComparison, run37Report, run37Results, run37Review, run37Walkthrough } from "./__fixtures__/run-37/run-37.js";
import type { VerifyReport } from "./verify-report.js";

const base = (over: Partial<EvidenceMarkdownInput> = {}): EvidenceMarkdownInput => ({
  task: { id: "TASK-1", title: "A title" },
  runId: 5,
  projectSlug: "proj",
  diffStat: " a.ts | 3 ++-\n 2 files changed, 10 insertions(+), 4 deletions(-)\n",
  branch: "factory/TASK-1-r1",
  baseSha: "abc",
  gitLog: "abc1234 one\ndef5678 two\n",
  steps: [{ role: "implement", state: "done", costUsd: 0.5, durationMs: 1000, startedAt: null, endedAt: null }],
  report: undefined,
  verify: "missing",
  results: [],
  capturedFiles: ["factory/git-log.txt"],
  ...over,
});

const headings = (md: string): string[] => md.split("\n").filter((l) => /^#{1,3} /.test(l));
const entry = { status: "pass" as const, method: "test" as const, proof: "p", artifacts: [] as string[], note: "n" };
const cleanReport = { writeUp: "w", driveGuidance: { found: true, source: "s" }, criteria: [{ kind: "ac", number: 1, ...entry }], checks: [], walkthrough: [], decisions: [] } as VerifyReport;
const cleanResult: PageResult & { name: null } = { kind: "ac", number: 1, name: null, text: "one", result: "pass", artifacts: [], note: "" };
const clean = (over: Partial<EvidenceMarkdownInput> = {}) => base({ report: cleanReport, verify: "ran", results: [cleanResult], review: { blocking: false, markdown: "fine", problems: [], decisions: [], fixRounds: 0 }, ...over });

describe("the evidence page", () => {
  it("follows the page order, with every section present", () => {
    const md = renderEvidenceMarkdown(
      base({
        report: { ...cleanReport, decisions: [{ severity: "green", text: "chose x" }], walkthrough: [] } as VerifyReport,
        verify: "ran",
        results: [cleanResult],
        walkthrough: [{ scenario: "S", spec: "spec", steps: [{ step: "1", caption: "c", notObserved: "n" }] }],
        review: {
          blocking: true,
          markdown: "r",
          fixRounds: 0,
          decisions: [],
          problems: [{ title: "Broken", severity: "red", group: "wrong or missing", requirements: ["AC 1: one"], expected: "", actual: "a", comments: "", proposedFix: "f", checkAfterMerge: "look later" }],
        },
      }),
    );
    expect(headings(md)).toEqual([
      "# TASK-1: A title",
      "## Problems",
      "### Wrong or missing",
      "### Unobserved or weakly checked",
      "## Check after merge",
      "## Decisions the agent made",
      "## Walkthrough",
      "### S",
      "## Coverage",
      "## Factory facts",
      "## Verify write-up",
      "## Review",
      "## Results",
      "## Captured by factory",
    ]);
    const lines = md.split("\n");
    expect(lines[2]).toBe("Run 5 · proj · branch `factory/TASK-1-r1` · 2 commits · 2 files, +10 / -4");
    expect(lines[4]).toContain("| Correctness | Completeness | Verification | Compliance | Agent decisions |");
    expect(md.match(/<details>/g)).toHaveLength(1);
    expect(md.indexOf("<details>")).toBeGreaterThan(md.indexOf("## Coverage"));
    expect(md.indexOf("</details>")).toBeGreaterThan(md.indexOf("## Captured by factory"));
    expect(md).toContain("Proposed fixes have not been made. Adopt them in a send-back, or leave them.");
  });

  it("has no Problems heading and no group headings on a clean run, and keeps the walkthrough and coverage", () => {
    const md = renderEvidenceMarkdown(clean());
    expect(md).not.toContain("## Problems");
    expect(md).not.toMatch(/### (Wrong or missing|Incomplete|Unobserved or weakly checked)/);
    expect(md).not.toContain("## Check after merge");
    expect(md).toContain("| 🟢 no bugs found | 🟢 all criteria met in full | 🟢 all results shown | 🟢 all items met | 🟢 none |");
    expect(headings(md)).toContain("## Coverage");
  });

  it("shows only the group heading of the one problem", () => {
    const md = renderEvidenceMarkdown(
      clean({ review: { blocking: false, markdown: "m", fixRounds: 0, decisions: [], problems: [{ title: "Gap", severity: "yellow", group: "incomplete", requirements: [], expected: "", actual: "a", comments: "", proposedFix: "f" }] } }),
    );
    expect(headings(md).filter((h) => h.startsWith("###"))).toEqual(["### Incomplete"]);
    expect(md).toContain("🟡 **Gap** · no requirement");
    expect(md).not.toContain("- Expected:");
  });

  it("escapes markdown specials in a title and prints a Comments line only when there is one", () => {
    const md = renderEvidenceMarkdown(
      clean({ review: { blocking: true, markdown: "m", fixRounds: 0, decisions: [], problems: [{ title: "a | b <i>", severity: "red", group: "wrong or missing", requirements: [], expected: "e", actual: "a", comments: "", proposedFix: "f" }] } }),
    );
    expect(md).toContain("**a \\| b \\<i\\>**");
    expect(md).not.toContain("- Comments:");
  });

  it("renders a review stored before problems and decisions existed", () => {
    const md = renderEvidenceMarkdown(clean({ review: { blocking: true, markdown: "an old review", fixRounds: 0 } }));
    expect(md).not.toContain("## Problems");
    expect(md).toContain("an old review");
  });

  it("renders with no commits, no base and no diff stat", () => {
    const md = renderEvidenceMarkdown(clean({ gitLog: "", baseSha: null, branch: null, diffStat: "" }));
    expect(md.split("\n")[2]).toBe("Run 5 · proj · branch `(none)` · 0 commits");
  });

  it("puts Earlier rounds inside the collapsed block", () => {
    const md = renderEvidenceMarkdown(clean({ earlierRounds: [{ round: 1, link: "round-1-evidence.md" }] }));
    expect(md.indexOf("## Earlier rounds")).toBeGreaterThan(md.indexOf("<details>"));
    expect(md.indexOf("## Earlier rounds")).toBeLessThan(md.indexOf("</details>"));
  });

  it("still gives a scorecard and a red Verification problem when verify did not report", () => {
    const md = renderEvidenceMarkdown(base({ verify: "invalid" }));
    expect(md).toContain("### Unobserved or weakly checked");
    expect(md).toContain("🔴 **The verify report was invalid, so nothing was shown**");
  });

  it("raises a yellow problem and a list line for a requirement checked only after merge, and cites the disagreement as one comment", () => {
    const report = { ...cleanReport, criteria: [{ kind: "ac", number: 1, ...entry, checkAfterMerge: "the next real run behaves differently" }] } as VerifyReport;
    const md = renderEvidenceMarkdown(clean({ report }));
    expect(md).toContain("## Check after merge");
    expect(md).toContain("- **AC 1: one**: the next real run behaves differently");
    expect(md).toContain("🟡 **AC 1 can only be checked after merge**");
  });

  it("names no agent outside the collapsed narrative", () => {
    const md = renderEvidenceMarkdown(
      clean({
        review: {
          blocking: true,
          markdown: "m",
          fixRounds: 0,
          decisions: [],
          problems: [{ title: "Bug", severity: "yellow", group: "wrong or missing", requirements: ["AC 1: one"], expected: "", actual: "a", comments: "", proposedFix: "f" }],
        },
      }),
    );
    const visible = md.slice(0, md.indexOf("<details>"));
    expect(visible).toContain("Verify reported pass for AC 1; review found a problem here.");
    expect(visible.replace("Verify reported pass for AC 1; review found a problem here.", "")).not.toMatch(/verify agent|reviewer|verify said|review said/i);
  });
});

describe("run 37 fixture against the mockup", () => {
  // "Equivalent" means: the same headings in the same order, the same scorecard dots, the same dot and title
  // on every problem and decision in each group, and the same requirement and dot on every Coverage row.
  // Not compared: the mockup's italic note, its invented Walkthrough content, each cell's wording after the
  // dot, a requirement's wording after its title, and the Status, Method, Proof and Review columns.
  const mockup = readFileSync(new URL("../../../../spikes/evidence-format/run-37-mockup.md", import.meta.url), "utf8");
  const page = renderEvidenceMarkdown(
    base({
      task: { id: "TASK-172", title: "Daemon trusts macOS system certificates and logs why Copilot checks fail" },
      runId: 37,
      projectSlug: "vsagent",
      branch: "factory/TASK-172-r1",
      gitLog: "abc1234 one\n",
      diffStat: " 8 files changed, 223 insertions(+), 12 deletions(-)\n",
      report: run37Report,
      verify: "ran",
      results: run37Results,
      walkthrough: run37Walkthrough.map((s) => ({ scenario: s.scenario, spec: "", steps: s.steps.map((st, i) => ({ step: String(i + 1), caption: "", ...st })) })),
      baseComparison: run37BaseComparison,
      review: { blocking: true, markdown: run37Review.review, problems: run37Review.problems, decisions: run37Review.decisions, fixRounds: 0 },
    }),
  );
  const DOTS = /^(🔴|🟡|🟢)/u;
  const normalize = (t: string): string => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const sectionOf = (md: string, heading: string): string[] => {
    const lines = md.split("\n");
    const start = lines.indexOf(heading);
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => /^##? /.test(l) || l.startsWith("<details>") || l === "---");
    return end < 0 ? rest : rest.slice(0, end);
  };
  const dotTitles = (lines: string[]): string[] => lines.filter((l) => DOTS.test(l)).map((l) => `${DOTS.exec(l)![1]} ${/\*\*(.+?)\*\*/.exec(l)?.[1] ?? ""}`);
  const tableRows = (lines: string[]): string[][] => lines.filter((l) => l.startsWith("|")).slice(2).map((l) => l.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim()));

  it("has the same headings in the same order", () => {
    const wanted = ["# TASK-172", "## Problems", "### Wrong or missing", "### Incomplete", "### Unobserved or weakly checked", "## Decisions the agent made", "## Walkthrough", "### Scenario A", "### Scenario B", "### Scenario C", "## Coverage"];
    const top = (md: string) => headings(md).map((h) => h.split(":")[0]!).filter((h) => wanted.includes(h));
    expect(top(page)).toEqual(wanted);
    expect(top(mockup)).toEqual(wanted);
  });

  it("has the same header facts", () => {
    expect(page.split("\n")[2]).toBe("Run 37 · vsagent · branch `factory/TASK-172-r1` · 1 commit · 8 files, +223 / -12");
  });

  it("has the same scorecard dots, and Completeness names a count where the mockup joins two titles", () => {
    const dots = (md: string) => tableRows(sectionOfScorecard(md))[0]!.map((c) => DOTS.exec(c)![1]);
    const sectionOfScorecard = (md: string): string[] => md.split("\n").filter((l) => l.startsWith("|")).slice(0, 3);
    expect(dots(page)).toEqual(dots(mockup));
    expect(tableRows(sectionOfScorecard(page))[0]![1]).toContain(", +1 more");
  });

  it.each(["### Wrong or missing", "### Incomplete", "### Unobserved or weakly checked"])("has the same problems, with dots and titles, in %s", (heading) => {
    expect(dotTitles(sectionOf(page, heading))).toEqual(dotTitles(sectionOf(mockup, heading)));
  });

  it("has the same decisions", () => {
    const wanted = (md: string) => dotTitles(sectionOf(md, "## Decisions the agent made")).map((d) => d.replace(/\.$/, ""));
    expect(wanted(page)).toEqual(wanted(mockup));
  });

  it("has the same Coverage rows with the same dots, except AC 7", () => {
    const rows = (md: string) => tableRows(sectionOf(md, "## Coverage").filter((l) => !l.startsWith("Method:") && !l.startsWith("**test**"))).filter((r) => r.length >= 5);
    const mine = rows(page).map((r) => [normalize(r[0]!), DOTS.exec(r[1]!)![1]]);
    const theirs = rows(mockup).map((r) => [normalize(r[0]!), DOTS.exec(r[1]!)![1]]);
    expect(mine.map((r) => r[0])).toEqual(theirs.map((r) => r[0]));
    // The mockup marks AC 7 yellow because its test is weak; the stored report passes it and the review problem is green,
    // so the page shows green. Every other row has the mockup's dot.
    const differing = mine.flatMap((r, i) => (r[1] === theirs[i]![1] ? [] : [r[0]]));
    expect(differing).toEqual(["ac 7 no token in logs or errors"]);
  });

  it("puts a Comments line on the problem where verify reported pass and review found a bug", () => {
    expect(page).toContain("Verify reported pass for AC 5; review found a problem here.");
    expect(page).not.toContain("Verify reported pass for AC 7");
  });

  it("holds the narrative in one collapsed block", () => {
    expect(page.match(/<details>/g)).toHaveLength(1);
    expect(page.slice(0, page.indexOf("<details>"))).not.toMatch(/verify agent|reviewer/i);
  });
});
