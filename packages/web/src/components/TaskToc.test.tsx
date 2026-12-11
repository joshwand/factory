// @vitest-environment jsdom
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TaskToc, activeSectionId } from "./TaskToc.js";

let root: Root | undefined;
let container: HTMLElement;

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
});

const labels = ["Run", "Evidence", "Description", "Steps", "Diff"];

/** Renders the nav next to a content container with one section per label; returns the nav host, the headings and the content. */
function mount(tops: Record<string, number> = {}) {
  container = document.createElement("div");
  document.body.append(container);
  const content = document.createElement("div");
  const sections = labels.map((label, i) => {
    const el = document.createElement("section");
    el.className = "task-section";
    el.innerHTML = `<h3>${label}</h3>`;
    const heading = el.querySelector("h3")!;
    heading.scrollIntoView = vi.fn();
    heading.getBoundingClientRect = () => ({ top: tops[label] ?? i * 1000 }) as DOMRect;
    content.append(el);
    return heading;
  });
  const host = document.createElement("div");
  container.append(host, content);
  const ref = createRef<HTMLElement>();
  (ref as { current: HTMLElement | null }).current = content;
  root = createRoot(host);
  act(() => root!.render(<TaskToc contentRef={ref} />));
  return { host, sections, content };
}

describe("activeSectionId", () => {
  it("picks the last section above the line, else the first", () => {
    const tops = [{ id: "a", top: -300 }, { id: "b", top: 10 }, { id: "c", top: 500 }];
    expect(activeSectionId(tops, 100)).toBe("b");
    expect(activeSectionId([{ id: "a", top: 400 }], 100)).toBe("a");
    expect(activeSectionId([], 100)).toBeUndefined();
  });
});

describe("TaskToc", () => {
  it("builds its links from the headings on the page and scrolls on click", () => {
    const { host, sections } = mount();
    const links = [...host.querySelectorAll("a")];
    expect(links.map((a) => a.textContent)).toEqual(labels);
    expect(links.map((a) => a.getAttribute("href"))).toEqual(sections.map((h) => `#${h.id}`));
    expect(host.querySelectorAll('[aria-current="true"]')).toHaveLength(1);
    act(() => links[3]!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
    expect(sections[3]!.scrollIntoView).toHaveBeenCalled();
    expect(links[3]!.getAttribute("aria-current")).toBe("true");
  });

  it("adds and removes links when sections appear and disappear", async () => {
    const { host, content } = mount();
    const extra = document.createElement("section");
    extra.className = "task-section";
    extra.innerHTML = "<h3>Questions</h3>";
    await act(async () => {
      content.append(extra);
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });
    expect([...host.querySelectorAll("a")].map((a) => a.textContent)).toContain("Questions");
    await act(async () => {
      extra.remove();
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    });
    expect([...host.querySelectorAll("a")].map((a) => a.textContent)).toEqual(labels);
  });

  it("keeps the same links and current link when a section's rendered content is replaced", async () => {
    const { host, content } = mount();
    const doc = document.createElement("div");
    doc.className = "evidence-markdown";
    doc.innerHTML = "<h2>Scorecard</h2><h2>Problems</h2>";
    const evidence = content.querySelectorAll("section")[1]!;
    const settle = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));
    await act(async () => {
      evidence.append(doc);
      await settle();
    });
    const before = [...host.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);
    expect(before.map((b) => b[0])).toEqual(["Run", "Evidence", "Scorecard", "Problems", "Description", "Steps", "Diff"]);
    const current = host.querySelector('[aria-current="true"]')?.textContent;
    await act(async () => {
      doc.innerHTML = "<h2>Scorecard</h2><h2>Problems</h2>";
      await settle();
    });
    expect([...host.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")])).toEqual(before);
    expect(host.querySelector('[aria-current="true"]')?.textContent).toBe(current);
  });

  it("keeps the clicked link current after the scroll ends until the reader scrolls by hand", () => {
    const tops: Record<string, number> = {};
    const { host } = mount(tops);
    const links = [...host.querySelectorAll("a")];
    act(() => links[1]!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 })));
    // The clicked section is short or near the page end, so another section sits above the active line.
    labels.forEach((l, i) => (tops[l] = (i - 2) * 100));
    act(() => window.dispatchEvent(new Event("scroll")));
    act(() => window.dispatchEvent(new Event("scrollend")));
    act(() => window.dispatchEvent(new Event("scroll")));
    expect(links[1]!.getAttribute("aria-current")).toBe("true");
    act(() => window.dispatchEvent(new Event("wheel")));
    act(() => window.dispatchEvent(new Event("scroll")));
    expect(links[1]!.getAttribute("aria-current")).toBeNull();
    expect(links[3]!.getAttribute("aria-current")).toBe("true");
  });
});
