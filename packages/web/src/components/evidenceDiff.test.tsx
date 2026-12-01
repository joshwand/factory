import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ArtifactViewer } from "./ArtifactViewer.js";
import { AUTO_COLLAPSE_LINES, DiffFileBlock, DiffView } from "./DiffView.js";
import { EVIDENCE_REJECTED_NOTICE, EvidenceEmpty, EvidencePanel, EvidenceRejectedNotice } from "./EvidencePanel.js";

describe("evidence and diff components", () => {
  it("EvidencePanel server-renders its loading line", () => {
    expect(renderToString(<EvidencePanel runId={1} artifactHref={(p) => `/a/${p}`} />)).toContain("Loading evidence");
  });

  it("ArtifactViewer server-renders a loading line for text and a link back", () => {
    const html = renderToString(<ArtifactViewer runId={1} path="artifacts/a.log" backHref="/back" />);
    expect(html).toContain("Loading artifacts/a.log");
    expect(html).toContain('href="/back"');
  });

  it("ArtifactViewer renders images and downloads without fetching", () => {
    expect(renderToString(<ArtifactViewer runId={1} path="s.png" backHref="/b" />)).toContain('src="/api/runs/1/evidence/s.png"');
    expect(renderToString(<ArtifactViewer runId={1} path="v.webm" backHref="/b" />)).toContain("Download v.webm");
  });

  it("DiffView server-renders its loading line", () => {
    expect(renderToString(<DiffView runId={1} />)).toContain("Loading diff");
  });

  const diffFile = (lines: number) => ({
    oldPath: "a.txt",
    newPath: "a.txt",
    status: "modified" as const,
    additions: lines,
    deletions: 0,
    hunks: [{ header: "@@ -0,0 +1 @@", lines: Array.from({ length: lines }, (_, i) => ({ kind: "add" as const, text: `row${i}`, newNo: i + 1 })) }],
  });

  it("DiffFileBlock renders hunk rows for small files and skips them for large collapsed ones", () => {
    expect(renderToString(<DiffFileBlock file={diffFile(3)} index={0} />)).toContain("row2");
    const large = renderToString(<DiffFileBlock file={diffFile(AUTO_COLLAPSE_LINES + 1)} index={0} />);
    expect(large).not.toContain("row0");
    expect(large).toContain("a.txt");
  });

  it("DiffFileBlock shows a mode-only change", () => {
    const file = { ...diffFile(0), hunks: [], modeChange: { from: "100644", to: "100755" } };
    expect(renderToString(<DiffFileBlock file={file} index={0} />)).toContain("mode 100644 -&gt; 100755");
  });

  it("EvidenceRejectedNotice says the evidence folder is a link or resolves elsewhere", () => {
    const html = renderToString(<EvidenceRejectedNotice />);
    expect(html).toContain(EVIDENCE_REJECTED_NOTICE);
    expect(EVIDENCE_REJECTED_NOTICE).toBe("The evidence folder for this run is a link or resolves elsewhere, so it is not shown.");
  });

  it("EvidenceEmpty shows only the refusal notice when the root was refused, and only the empty line otherwise", () => {
    const refused = renderToString(<EvidenceEmpty rootRejected />);
    expect(refused).toContain(EVIDENCE_REJECTED_NOTICE);
    expect(refused).not.toContain("This run has no evidence yet.");
    const empty = renderToString(<EvidenceEmpty rootRejected={false} />);
    expect(empty).toContain("This run has no evidence yet.");
    expect(empty).not.toContain(EVIDENCE_REJECTED_NOTICE);
  });

  it("EvidencePanel accepts a reload key", () => {
    expect(renderToString(<EvidencePanel runId={1} artifactHref={(p) => p} reloadKey="done:4" />)).toContain("Loading evidence");
  });
});
