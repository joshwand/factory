// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DIFF_CONFLICT_MESSAGES, DiffView } from "./DiffView.js";

const RUN_ID = 5;
const UNIFIED = "diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1 +1 @@\n-one\n+two\n";
const diffBody = { mergeBase: "abc", files: [{ path: "a.txt", status: "M", added: 1, deleted: 1 }], unified: UNIFIED };
const branchMissing = { error: { code: "branch-missing", message: "run 5 has no branch" } };

let root: Root | undefined;
let container: HTMLElement;

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  container?.remove();
  vi.unstubAllGlobals();
});

async function render(element: React.ReactElement): Promise<void> {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root!.render(element));
}

async function rerender(element: React.ReactElement): Promise<void> {
  await act(async () => root!.render(element));
}

describe("DiffView after the run is merged", () => {
  it("keeps the diff already shown and no refresh error when the deleted branch makes the reload fail", async () => {
    const answers = [json(diffBody), json(branchMissing, 409)];
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(answers.shift()!)));
    await render(<DiffView runId={RUN_ID} reloadKey="a" />);
    expect(container.textContent).toContain("a.txt");
    await rerender(<DiffView runId={RUN_ID} reloadKey="b" branchRemoved />);
    expect(container.textContent).toContain("a.txt");
    expect(container.textContent).not.toContain(DIFF_CONFLICT_MESSAGES["branch-missing"]);
    expect(container.querySelector(".error")).toBeNull();
  });

  it("still shows the refresh error for a run that is not merged", async () => {
    const answers = [json(diffBody), json(branchMissing, 409)];
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(answers.shift()!)));
    await render(<DiffView runId={RUN_ID} reloadKey="a" />);
    await rerender(<DiffView runId={RUN_ID} reloadKey="b" />);
    expect(container.textContent).toContain(DIFF_CONFLICT_MESSAGES["branch-missing"]);
  });
});
