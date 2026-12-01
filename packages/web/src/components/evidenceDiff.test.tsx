import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ArtifactViewer } from "./ArtifactViewer.js";
import { DiffView } from "./DiffView.js";
import { EvidencePanel } from "./EvidencePanel.js";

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
});
