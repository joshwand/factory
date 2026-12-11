import { useEffect, useRef, useState } from "react";
import type { MouseEvent, RefObject } from "react";
import { scanToc, type TocEntry } from "../lib/toc.js";

export const TOC_LABEL = "On this page";
export const TOC_NAV_LABEL = "Page sections";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
/** A section counts as current once its top is within this fraction of the window height from the top. */
const ACTIVE_LINE_FRACTION = 0.25;
/** Events that show the reader is scrolling by hand, which ends the pin on the link they clicked. */
const USER_SCROLL_EVENTS = ["wheel", "touchstart", "keydown", "pointerdown"] as const;

function tocKey(entries: TocEntry[]): string {
  return entries.map((e) => `${e.depth}:${e.id}:${e.label}`).join("|");
}

/** The id of the last section whose top is above the active line, or the first one when none is. */
export function activeSectionId(tops: { id: string; top: number }[], line: number): string | undefined {
  let active = tops[0]?.id;
  for (const entry of tops) if (entry.top <= line) active = entry.id;
  return active;
}

/** Jump links to the sections of the task page; the link of the section near the top of the window is marked current. */
export function TaskToc({ contentRef }: { contentRef: RefObject<HTMLElement | null> }) {
  const [entries, setEntries] = useState<TocEntry[]>([]);
  const [active, setActive] = useState<string | undefined>(undefined);
  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    let pending = 0;
    const rescan = (): void => {
      pending = 0;
      const next = scanToc(content);
      setEntries((previous) => (tocKey(previous) === tocKey(next) ? previous : next));
    };
    rescan();
    // Sections load and change after the first render, so the list follows the content.
    const observer = new MutationObserver(() => {
      if (pending === 0) pending = window.requestAnimationFrame(rescan);
    });
    observer.observe(content, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(pending);
    };
  }, [contentRef]);
  /** The id of the link the reader clicked; it stays current until the reader scrolls by hand. */
  const pinnedRef = useRef<string | undefined>(undefined);
  const key = tocKey(entries);
  useEffect(() => {
    const update = (): void => {
      if (pinnedRef.current !== undefined && entries.some((e) => e.id === pinnedRef.current)) return;
      const tops = entries.flatMap((e) => {
        const element = document.getElementById(e.id);
        return element ? [{ id: e.id, top: element.getBoundingClientRect().top }] : [];
      });
      setActive(activeSectionId(tops, window.innerHeight * ACTIVE_LINE_FRACTION));
    };
    const onUserScroll = (): void => {
      pinnedRef.current = undefined;
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    for (const name of USER_SCROLL_EVENTS) window.addEventListener(name, onUserScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      for (const name of USER_SCROLL_EVENTS) window.removeEventListener(name, onUserScroll);
    };
    // `key` identifies the entries; the array itself is rebuilt every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const onClick = (event: MouseEvent<HTMLAnchorElement>, id: string): void => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const target = document.getElementById(id);
    if (!target) return;
    event.preventDefault();
    const reduced = window.matchMedia?.(REDUCED_MOTION_QUERY).matches === true;
    pinnedRef.current = id;
    target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    setActive(id);
  };
  return (
    <nav className="task-toc" aria-label={TOC_NAV_LABEL}>
      <p className="task-toc-label">{TOC_LABEL}</p>
      <ul>
        {entries.map((e) => (
          <li key={e.id} className={e.depth > 0 ? "toc-sub" : undefined}>
            <a href={`#${e.id}`} className={e.id === active ? "active" : undefined} aria-current={e.id === active ? "true" : undefined} onClick={(event) => onClick(event, e.id)}>
              {e.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
