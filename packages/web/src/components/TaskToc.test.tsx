// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { buildToc } from "../lib/toc.js";
import { TaskToc, activeSectionId } from "./TaskToc.js";

let root: Root | undefined;
let container: HTMLElement;
const entries = buildToc({ planHeading: null, hasOpenQuestions: false, hasRun: true, isArtifact: false, hasSubtasksSection: false, detail: "detail", hasReferences: false, hasClosedQuestions: false });

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

describe("activeSectionId", () => {
  it("picks the last section above the line, else the first", () => {
    const tops = [{ id: "a", top: -300 }, { id: "b", top: 10 }, { id: "c", top: 500 }];
    expect(activeSectionId(tops, 100)).toBe("b");
    expect(activeSectionId([{ id: "a", top: 400 }], 100)).toBe("a");
    expect(activeSectionId([], 100)).toBeUndefined();
  });
});

describe("TaskToc", () => {
  it("links to each entry, marks one current and scrolls on click", () => {
    container = document.createElement("div");
    document.body.append(container);
    for (const e of entries) {
      const el = document.createElement("section");
      el.id = e.id;
      el.scrollIntoView = vi.fn();
      container.append(el);
    }
    const host = document.createElement("div");
    container.append(host);
    root = createRoot(host);
    act(() => root!.render(<TaskToc entries={entries} />));
    const links = [...host.querySelectorAll("a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(entries.map((e) => `#${e.id}`));
    expect(host.querySelectorAll('[aria-current="true"]')).toHaveLength(1);
    const target = document.getElementById(entries[3]!.id)!;
    act(() => links[3]!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
    expect(target.scrollIntoView).toHaveBeenCalled();
    expect(links[3]!.getAttribute("aria-current")).toBe("true");
  });
});
