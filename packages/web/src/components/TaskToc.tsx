import { useEffect, useState } from "react";
import type { MouseEvent } from "react";
import type { TocEntry } from "../lib/toc.js";

export const TOC_LABEL = "On this page";
export const TOC_NAV_LABEL = "Page sections";
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
/** A section counts as current once its top is within this fraction of the window height from the top. */
const ACTIVE_LINE_FRACTION = 0.25;

/** The id of the last section whose top is above the active line, or the first one when none is. */
export function activeSectionId(tops: { id: string; top: number }[], line: number): string | undefined {
  let active = tops[0]?.id;
  for (const entry of tops) if (entry.top <= line) active = entry.id;
  return active;
}

/** Jump links to the sections of the task page; the link of the section near the top of the window is marked current. */
export function TaskToc({ entries }: { entries: TocEntry[] }) {
  const [active, setActive] = useState<string | undefined>(entries[0]?.id);
  const key = entries.map((e) => e.id).join("|");
  useEffect(() => {
    const update = (): void => {
      const tops = entries.flatMap((e) => {
        const element = document.getElementById(e.id);
        return element ? [{ id: e.id, top: element.getBoundingClientRect().top }] : [];
      });
      setActive(activeSectionId(tops, window.innerHeight * ACTIVE_LINE_FRACTION));
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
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
    target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
    setActive(id);
  };
  return (
    <nav className="task-toc" aria-label={TOC_NAV_LABEL}>
      <p className="task-toc-label">{TOC_LABEL}</p>
      <ul>
        {entries.map((e) => (
          <li key={e.id}>
            <a href={`#${e.id}`} className={e.id === active ? "active" : undefined} aria-current={e.id === active ? "true" : undefined} onClick={(event) => onClick(event, e.id)}>
              {e.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
