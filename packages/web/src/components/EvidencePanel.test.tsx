// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { EvidencePanel } from "./EvidencePanel.js";

const SUMMARY_FILE = { path: "evidence.md", size: 1, mtime: 1 };
const LOG_FILE = { path: "a.log", size: 1, mtime: 1 };

let root: Root | undefined;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function mount(withSummary: boolean): Promise<HTMLElement> {
  const files = withSummary ? [LOG_FILE, SUMMARY_FILE] : [LOG_FILE];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => (url.endsWith("/evidence") ? Response.json({ files }) : new Response("# T\n\ntext"))),
  );
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(<EvidencePanel runId={3} artifactHref={(p) => `/a/${p}`} />);
  });
  return container;
}

describe("EvidencePanel file list", () => {
  it("sits in a closed details block, outside the rendered page, when evidence.md exists", async () => {
    const container = await mount(true);
    const details = container.querySelector("details.evidence-files-details")!;
    expect(details.hasAttribute("open")).toBe(false);
    expect(details.querySelector("summary")?.textContent).toBe("Evidence files (2)");
    expect(container.querySelector(".evidence-markdown")?.closest("details")).toBeNull();
  });

  it("is open when there is no evidence.md", async () => {
    const container = await mount(false);
    expect(container.querySelector("details.evidence-files-details")?.hasAttribute("open")).toBe(true);
  });
});
