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

/** An anchor that navigates in the page for plain left clicks and leaves modified clicks to the browser. */
export function Link(props: { to: Route; className?: string; children: ReactNode }) {
  const onClick = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(props.to);
  };
  return (
    <a href={routePath(props.to)} className={props.className} onClick={onClick}>
      {props.children}
    </a>
  );
}
