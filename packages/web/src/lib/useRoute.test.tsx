// @vitest-environment jsdom
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { PathLink, appRouteForHref, handleAppLinkClick } from "./useRoute.js";

function clickOn(html: string, init: MouseEventInit = {}): { prevented: boolean; path: string } {
  document.body.innerHTML = `<div id="c">${html}</div>`;
  const anchor = document.querySelector("a")!;
  const event = new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init });
  document.getElementById("c")!.addEventListener("click", (e) => handleAppLinkClick(e as never));
  anchor.dispatchEvent(event);
  return { prevented: event.defaultPrevented, path: window.location.pathname + window.location.search };
}

describe("appRouteForHref", () => {
  it("accepts app paths and rejects api, external and unknown paths", () => {
    expect(appRouteForHref("/p/alpha/t/TASK-1?artifact=a.log")).toMatchObject({ page: "task", artifact: "a.log" });
    expect(appRouteForHref("/api/runs/1/evidence/a.png")).toBeNull();
    expect(appRouteForHref("//evil.example/x")).toBeNull();
    expect(appRouteForHref("https://example.com")).toBeNull();
    expect(appRouteForHref("/nowhere")).toBeNull();
  });
});

describe("handleAppLinkClick", () => {
  it("routes a plain click on an app path through the router", () => {
    const spy = vi.spyOn(window.history, "pushState");
    const result = clickOn('<a href="/p/alpha/t/TASK-1?artifact=a.log">x</a>');
    expect(result.prevented).toBe(true);
    expect(spy).toHaveBeenCalled();
    expect(window.location.search).toBe("?artifact=a.log");
  });

  it("leaves api links, new-tab links and modified clicks to the browser", () => {
    expect(clickOn('<a href="/api/runs/1/evidence/a.png">x</a>').prevented).toBe(false);
    expect(clickOn('<a href="/p/alpha/t/TASK-1" target="_blank">x</a>').prevented).toBe(false);
    expect(clickOn('<a href="/p/alpha/t/TASK-1">x</a>', { ctrlKey: true }).prevented).toBe(false);
    expect(clickOn('<a href="https://example.com/">x</a>').prevented).toBe(false);
  });
});

describe("PathLink", () => {
  it("renders a plain anchor for server rendering", () => {
    expect(renderToString(<PathLink href="/p/a/t/T-1?artifact=x.log">go</PathLink>)).toContain('href="/p/a/t/T-1?artifact=x.log"');
  });
});
