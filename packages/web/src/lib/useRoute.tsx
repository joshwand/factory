import { type MouseEvent, type ReactNode, useEffect, useState } from "react";
import { type Route, parseRoute, routePath } from "./route.js";

const NAVIGATE_EVENT = "factory:navigate";

/** The route of the browser location; the board when there is no window (server rendering). */
const currentRoute = (): Route =>
  typeof window === "undefined" ? { page: "board" } : parseRoute(window.location.pathname, window.location.search);

/** Moves to a route with the History API and tells every useRoute hook. */
export function navigate(route: Route): void {
  window.history.pushState(null, "", routePath(route));
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

/** The current route, updated on navigate() calls and the browser's back and forward buttons. */
export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(currentRoute);
  useEffect(() => {
    const update = (): void => setRoute(currentRoute());
    window.addEventListener("popstate", update);
    window.addEventListener(NAVIGATE_EVENT, update);
    return () => {
      window.removeEventListener("popstate", update);
      window.removeEventListener(NAVIGATE_EVENT, update);
    };
  }, []);
  return route;
}

/** True for a plain left click that the browser should not handle itself. */
function isPlainLeftClick(event: { defaultPrevented: boolean; button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }): boolean {
  return !event.defaultPrevented && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;
}

/** Prefix of server API paths, which are never app routes. */
const API_PATH_PREFIX = "/api/";

/** The app route a same-origin app path points to, or null for anything the browser should load itself. */
export function appRouteForHref(href: string): Route | null {
  if (!href.startsWith("/") || href.startsWith("//") || href.startsWith(API_PATH_PREFIX)) return null;
  const url = new URL(href, "http://placeholder.invalid");
  const route = parseRoute(url.pathname, url.search);
  return route.page === "not-found" ? null : route;
}

/** Click handler for a container of server-rendered links: routes app paths through the router. */
export function handleAppLinkClick(event: MouseEvent<HTMLElement>): void {
  if (!isPlainLeftClick(event)) return;
  const anchor = (event.target as Element | null)?.closest?.("a");
  if (!anchor || anchor.getAttribute("target") === "_blank" || anchor.hasAttribute("download")) return;
  const route = appRouteForHref(anchor.getAttribute("href") ?? "");
  if (route === null) return;
  event.preventDefault();
  navigate(route);
}

/** An anchor for an app path (such as an artifact viewer URL) that navigates in the page for plain left clicks. */
export function PathLink(props: { href: string; className?: string; children: ReactNode }) {
  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    const route = appRouteForHref(props.href);
    if (route === null || !isPlainLeftClick(event)) return;
    event.preventDefault();
    navigate(route);
  };
  return (
    <a href={props.href} className={props.className} onClick={onClick}>
      {props.children}
    </a>
  );
}

/** An anchor that navigates in the page for plain left clicks and leaves modified clicks to the browser. */
export function Link(props: { to: Route; className?: string; children: ReactNode }) {
  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (!isPlainLeftClick(event)) return;
    event.preventDefault();
    navigate(props.to);
  };
  return (
    <a href={routePath(props.to)} className={props.className} onClick={onClick}>
      {props.children}
    </a>
  );
}
