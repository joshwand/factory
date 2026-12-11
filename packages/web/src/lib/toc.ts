/** One link of the page table of contents. */
export interface TocEntry {
  id: string;
  label: string;
  /** 0 for a page section, 1 for a heading inside a section's rendered content. */
  depth: number;
}

/** Prefix of the ids given to headings that have none. */
export const TOC_ID_PREFIX = "toc-";
/** Selector of the top-level sections of the page; each one's first heading is its entry. */
export const TOC_SECTION_SELECTOR = "section.task-section";
/** Selector of rendered documents whose own headings are listed under their section. */
export const TOC_DOCUMENT_SELECTOR = ".evidence-markdown";
/** Heading levels looked at inside a rendered document, shallowest first; only the shallowest level present is listed. */
export const TOC_DOCUMENT_HEADING_LEVELS = [1, 2, 3] as const;

/** A lowercase dashed slug of the heading text. */
export function slugify(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

/**
 * The table of contents of what is on the page now, in document order: the first heading of each
 * section, and under it the headings of the shallowest level inside its rendered documents.
 * Headings without an id get one, so the links have targets.
 */
export function scanToc(root: ParentNode): TocEntry[] {
  const used = new Set<string>();
  for (const el of root.querySelectorAll("[id]")) used.add(el.id);
  const entryFor = (heading: Element, depth: number): TocEntry | null => {
    const label = heading.textContent?.trim() ?? "";
    if (label === "") return null;
    if (heading.id === "") {
      const base = TOC_ID_PREFIX + (slugify(label) || "section");
      let id = base;
      for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
      used.add(id);
      heading.id = id;
    }
    return { id: heading.id, label, depth };
  };
  const entries: TocEntry[] = [];
  for (const section of root.querySelectorAll(TOC_SECTION_SELECTOR)) {
    const heading = section.querySelector("h3");
    if (!heading) continue;
    const top = entryFor(heading, 0);
    if (top) entries.push(top);
    for (const doc of section.querySelectorAll(TOC_DOCUMENT_SELECTOR)) {
      const level = TOC_DOCUMENT_HEADING_LEVELS.find((l) => doc.querySelector(`h${l}`) !== null);
      if (level === undefined) continue;
      for (const h of doc.querySelectorAll(`h${level}`)) {
        const entry = entryFor(h, 1);
        if (entry) entries.push(entry);
      }
    }
  }
  return entries;
}
