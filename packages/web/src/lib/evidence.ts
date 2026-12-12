import DOMPurify from "dompurify";
import { marked } from "marked";
import { evidenceFileUrl } from "./api.js";

/** Extensions (lower case, with the dot) that the in-app artifact viewer shows as text. */
export const TEXT_ARTIFACT_EXTENSIONS: ReadonlySet<string> = new Set([
  ".txt",
  ".log",
  ".md",
  ".patch",
  ".diff",
  ".json",
  ".yaml",
  ".yml",
  ".csv",
  ".ts",
  ".js",
  ".sh",
]);

/** Extensions shown inline as images. */
export const IMAGE_EXTENSIONS: ReadonlySet<string> = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp"]);

const SAFE_EXTERNAL_PROTOCOLS: ReadonlySet<string> = new Set(["http:", "https:"]);
/** Text before the first colon, when no `/`, `?` or `#` comes first. */
const SCHEME_PREFIX = /^([^/?#:]*):/;
/** Characters browsers ignore inside a URL scheme (controls and spaces). */
// eslint-disable-next-line no-control-regex
const URL_IGNORED_CHARS = /[\u0000-\u0020]/g;
/** Schemes that make a reference external; any other `name:rest` is a relative file name containing a colon. */
export const KNOWN_URL_SCHEMES: ReadonlySet<string> = new Set([
  "http", "https", "javascript", "data", "file", "mailto", "vbscript", "blob", "ftp", "tel", "sms", "about", "chrome", "view-source", "ws", "wss",
]);

const ALLOWED_EXTERNAL_SCHEMES: ReadonlySet<string> = new Set(["http", "https"]);
/**
 * URI attribute filter for DOMPurify: rejects every known scheme except http(s). Anything
 * else (such as `foo:bar.txt`) is a relative file name; link and image targets are then
 * rewritten or removed by the hook in renderEvidenceHtml.
 */
export const ALLOWED_URI_REGEXP = new RegExp(
  `^(?!(?:${[...KNOWN_URL_SCHEMES].filter((scheme) => !ALLOWED_EXTERNAL_SCHEMES.has(scheme)).join("|")}):)`,
  "i",
);

/** Tags dropped from evidence HTML: forms, media and image maps can submit data or fetch remote content. */
export const FORBIDDEN_TAGS: readonly string[] = [
  "form", "input", "button", "textarea", "select", "video", "audio", "source", "track", "area", "map",
];

/** Attributes dropped from evidence HTML: inline styles, responsive image sources and download or submit targets. */
export const FORBIDDEN_ATTRIBUTES: readonly string[] = ["style", "srcset", "poster", "download", "action", "background", "cite"];

/** True when the reference starts with a known URL scheme (after ignoring characters browsers skip). */
function hasKnownScheme(value: string): boolean {
  const match = SCHEME_PREFIX.exec(value.replace(URL_IGNORED_CHARS, ""));
  return match !== null && KNOWN_URL_SCHEMES.has(match[1]!.toLowerCase());
}
const QUERY_OR_FRAGMENT = /[?#]/;
const EXTERNAL_REL = "noopener noreferrer";
const URL_PARSE_BASE = "http://placeholder.invalid";

export function extensionOf(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot).toLowerCase();
}

export function isTextArtifact(path: string): boolean {
  return TEXT_ARTIFACT_EXTENSIONS.has(extensionOf(path));
}

export function isImageArtifact(path: string): boolean {
  return IMAGE_EXTENSIONS.has(extensionOf(path));
}

/**
 * Resolves a relative reference against the evidence root. Returns the normalised
 * "/"-separated path, or null when it is empty or escapes the root.
 */
export function resolveEvidencePath(reference: string): string | null {
  let target = reference;
  const cut = target.search(QUERY_OR_FRAGMENT);
  if (cut >= 0) target = target.slice(0, cut);
  try {
    target = decodeURIComponent(target);
  } catch {
    return null;
  }
  if (target.includes("\\") || target.includes("\0") || target.startsWith("/")) return null;
  const parts: string[] = [];
  for (const segment of target.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") {
      if (parts.length === 0) return null;
      parts.pop();
    } else parts.push(segment);
  }
  return parts.length === 0 ? null : parts.join("/");
}

/** Rewrites one link or image attribute in place; removes it when it is unsafe. */
function rewriteAttribute(el: Element, attr: "href" | "src", runId: number, artifactHref: (path: string) => string): void {
  const value = el.getAttribute(attr);
  if (value === null) return;
  const isImage = el.tagName === "IMG";
  if (value.startsWith("#") && !isImage) return;
  if (hasKnownScheme(value) || value.startsWith("//")) {
    let protocol: string | null = null;
    try {
      protocol = new URL(value, URL_PARSE_BASE).protocol;
    } catch {
      protocol = null;
    }
    if (protocol !== null && SAFE_EXTERNAL_PROTOCOLS.has(protocol) && !isImage) {
      el.setAttribute("target", "_blank");
      el.setAttribute("rel", EXTERNAL_REL);
    } else el.removeAttribute(attr);
    return;
  }
  const resolved = resolveEvidencePath(value);
  if (resolved === null) {
    el.removeAttribute(attr);
    return;
  }
  const useViewer = !isImage && isTextArtifact(resolved);
  el.setAttribute(attr, useViewer ? artifactHref(resolved) : evidenceFileUrl(runId, resolved));
}

/*
 * Markers of the evidence page layout. They match the markdown that renderEvidenceMarkdown in
 * packages/core/src/engine/evidence.ts writes. A marker that is not found leaves that part of the
 * page as plain sanitized markdown.
 */
const HEADING_PROBLEMS = "Problems";
const HEADING_DECISIONS = "Decisions the agent made";
const HEADING_WALKTHROUGH = "Walkthrough";
const HEADING_COVERAGE = "Coverage";
const FRAME_COLUMN = "Frame";
const CAPTION_COLUMN = "Caption";
const NOT_OBSERVED_TEXT = "Not observed";

interface Severity {
  name: "red" | "yellow" | "green";
  dot: string;
  label: string;
}
const SEVERITIES: readonly Severity[] = [
  { name: "red", dot: "\u{1F534}", label: "blocks the merge" },
  { name: "yellow", dot: "\u{1F7E1}", label: "should be settled" },
  { name: "green", dot: "\u{1F7E2}", label: "minor or passed" },
];

export const CLASS_SEV_DOT = "sev-dot";
export const CLASS_PROBLEM_BLOCK = "problem-block";
export const CLASS_REPLY_SLOT = "problem-reply-slot";
export const CLASS_FRAME = "walkthrough-frame";
export const CLASS_NOT_OBSERVED = "not-observed";
export const CLASS_CAPTION_MERGED = "caption-merged";
export const CLASS_FRAME_CAPTION = "frame-caption";

function severityAtStart(text: string): Severity | undefined {
  return SEVERITIES.find((s) => text.startsWith(s.dot));
}

/** Wraps a severity dot at the very start of the element's own first text node in a labelled span. */
function wrapLeadingDot(el: Element): Severity | undefined {
  const first = el.firstChild;
  if (first === null || first.nodeType !== Node.TEXT_NODE) return undefined;
  const text = first.textContent ?? "";
  const severity = severityAtStart(text);
  if (severity === undefined) return undefined;
  const span = el.ownerDocument.createElement("span");
  span.className = `${CLASS_SEV_DOT} ${CLASS_SEV_DOT}-${severity.name}`;
  span.setAttribute("role", "img");
  span.setAttribute("aria-label", severity.label);
  span.textContent = severity.dot;
  first.textContent = text.slice(severity.dot.length);
  el.insertBefore(span, first);
  return severity;
}

/** The elements after a level-2 heading with this text, up to the next level-2 heading. */
function sectionAfter(root: ParentNode, heading: string): Element[] {
  const start = [...root.children].find((h) => h.tagName === "H2" && h.textContent?.trim() === heading);
  if (start === undefined) return [];
  const out: Element[] = [];
  for (let el = start.nextElementSibling; el !== null && el.tagName !== "H2"; el = el.nextElementSibling) out.push(el);
  return out;
}

function startsProblem(el: Element): boolean {
  if (el.tagName !== "P") return false;
  const first = el.firstChild;
  const second = first?.nextSibling;
  return first?.nodeType === Node.TEXT_NODE && severityAtStart(first.textContent ?? "") !== undefined && second?.nodeName === "STRONG";
}

function presentProblems(root: ParentNode, doc: Document): void {
  const section = sectionAfter(root, HEADING_PROBLEMS);
  for (let i = 0; i < section.length; i += 1) {
    const para = section[i]!;
    if (!startsProblem(para)) continue;
    const severity = severityAtStart(para.firstChild!.textContent ?? "")!;
    const block = doc.createElement("div");
    block.className = CLASS_PROBLEM_BLOCK;
    block.setAttribute("data-severity", severity.name);
    para.before(block);
    block.append(para);
    const next = section[i + 1];
    if (next?.tagName === "UL") {
      block.append(next);
      i += 1;
    }
    wrapLeadingDot(para);
    const slot = doc.createElement("div");
    slot.className = CLASS_REPLY_SLOT;
    block.append(slot);
  }
}

function presentDecisions(root: ParentNode): void {
  for (const el of sectionAfter(root, HEADING_DECISIONS)) {
    if (el.tagName === "UL") for (const li of el.querySelectorAll(":scope > li")) wrapLeadingDot(li);
  }
}

function presentScorecard(root: ParentNode): void {
  const table = [...root.children].find((el) => el.tagName === "TABLE");
  const firstHeading = [...root.children].find((el) => el.tagName === "H2");
  if (table === undefined || (firstHeading !== undefined && firstHeading.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING)) return;
  for (const cell of table.querySelectorAll("tbody td")) wrapLeadingDot(cell);
}

function presentCoverage(root: ParentNode): void {
  for (const el of sectionAfter(root, HEADING_COVERAGE)) {
    for (const cell of el.tagName === "TABLE" ? el.querySelectorAll("tbody td") : []) wrapLeadingDot(cell);
  }
}

/** The frame link's href, when it points at an image file under the run's evidence URL. */
function checkedImageHref(link: Element, runId: number): string | null {
  const href = link.getAttribute("href");
  const prefix = evidenceFileUrl(runId, "");
  if (href === null || !href.startsWith(prefix)) return null;
  return isImageArtifact(href.slice(prefix.length)) ? href : null;
}

function presentFrameRow(row: Element, frameIndex: number, captionIndex: number, runId: number, doc: Document): void {
  const cells = row.querySelectorAll(":scope > td");
  const frameCell = cells[frameIndex];
  if (frameCell === undefined) return;
  const caption = captionIndex >= 0 ? cells[captionIndex] : undefined;
  if (frameCell.querySelector("strong")?.textContent?.trim() === NOT_OBSERVED_TEXT) {
    frameCell.classList.add(CLASS_NOT_OBSERVED);
    return;
  }
  const link = frameCell.querySelector("a");
  const href = link === null ? null : checkedImageHref(link, runId);
  if (href === null) return;
  const captionText = caption?.textContent?.trim() ?? "";
  const hasCaption = captionText !== "" && captionText !== "-";
  const figure = doc.createElement("figure");
  figure.className = CLASS_FRAME;
  const anchor = doc.createElement("a");
  anchor.setAttribute("href", href);
  anchor.setAttribute("target", "_blank");
  anchor.setAttribute("rel", EXTERNAL_REL);
  const img = doc.createElement("img");
  img.setAttribute("src", href);
  img.setAttribute("alt", hasCaption ? captionText : (link?.textContent ?? ""));
  img.setAttribute("loading", "lazy");
  anchor.append(img);
  figure.append(anchor);
  if (hasCaption && caption !== undefined) {
    const figcaption = doc.createElement("figcaption");
    figcaption.textContent = captionText;
    figure.append(figcaption);
    caption.classList.add(CLASS_CAPTION_MERGED);
  }
  frameCell.replaceChildren(figure);
}

function presentWalkthrough(root: ParentNode, runId: number, doc: Document): void {
  for (const table of sectionAfter(root, HEADING_WALKTHROUGH).flatMap((el) => (el.tagName === "TABLE" ? [el] : []))) {
    const headers = [...table.querySelectorAll("thead th")].map((th) => th.textContent?.trim());
    const frameIndex = headers.indexOf(FRAME_COLUMN);
    if (frameIndex < 0) continue;
    const captionIndex = headers.indexOf(CAPTION_COLUMN);
    for (const row of table.querySelectorAll("tbody tr")) presentFrameRow(row, frameIndex, captionIndex, runId, doc);
    if (captionIndex >= 0 && table.querySelector(`td.${CLASS_CAPTION_MERGED}`) !== null) mergeCaptionColumn(table, frameIndex, captionIndex, doc);
  }
}

/** Hides the Caption column; rows that did not become figures keep their caption text under their frame cell. */
function mergeCaptionColumn(table: Element, frameIndex: number, captionIndex: number, doc: Document): void {
  for (const row of table.querySelectorAll("tbody tr")) {
    const cells = row.querySelectorAll(":scope > td");
    const frameCell = cells[frameIndex];
    const caption = cells[captionIndex];
    if (frameCell === undefined || caption === undefined || caption.classList.contains(CLASS_CAPTION_MERGED)) continue;
    const text = caption.textContent?.trim() ?? "";
    if (text !== "" && text !== "-") {
      const note = doc.createElement("div");
      note.className = CLASS_FRAME_CAPTION;
      note.textContent = text;
      frameCell.append(note);
    }
    caption.classList.add(CLASS_CAPTION_MERGED);
  }
  table.querySelectorAll("thead th")[captionIndex]?.classList.add(CLASS_CAPTION_MERGED);
}

/**
 * Shapes sanitized evidence HTML into the page layout: severity dots, problem blocks with a reply
 * slot, and walkthrough figures. Every rewrite matches only the shapes the generator produces and
 * leaves the HTML unchanged otherwise; any error returns the input as it was.
 */
export function presentEvidenceHtml(html: string, runId: number): string {
  try {
    const template = document.createElement("template");
    template.innerHTML = html;
    const root = template.content;
    const steps: (() => void)[] = [
      () => presentScorecard(root),
      () => presentProblems(root, document),
      () => presentDecisions(root),
      () => presentWalkthrough(root, runId, document),
      () => presentCoverage(root),
    ];
    for (const step of steps) {
      try {
        step();
      } catch {
        // A failed rewrite leaves that part of the page as plain markdown.
      }
    }
    return template.innerHTML;
  } catch {
    return html;
  }
}

/**
 * Renders evidence markdown to sanitized HTML. Relative links and images resolve against
 * the evidence root: text artifacts link to the in-app viewer, other files to the raw
 * evidence URL; references that escape the root and non-http(s) schemes lose their target.
 * The sanitized HTML is then shaped into the evidence page layout (see presentEvidenceHtml).
 */
export function renderEvidenceHtml(markdown: string, runId: number, artifactHref: (path: string) => string): string {
  const raw = marked.parse(markdown, { async: false, gfm: true });
  const hook = (node: Element): void => {
    if (typeof node.getAttribute !== "function") return;
    if (node.tagName === "A") rewriteAttribute(node, "href", runId, artifactHref);
    else if (node.tagName === "IMG") rewriteAttribute(node, "src", runId, artifactHref);
  };
  DOMPurify.addHook("afterSanitizeAttributes", hook);
  let sanitized: string;
  try {
    sanitized = DOMPurify.sanitize(raw, { USE_PROFILES: { html: true }, ALLOWED_URI_REGEXP, FORBID_TAGS: [...FORBIDDEN_TAGS], FORBID_ATTR: [...FORBIDDEN_ATTRIBUTES] });
  } finally {
    DOMPurify.removeHook("afterSanitizeAttributes", hook);
  }
  return presentEvidenceHtml(sanitized, runId);
}
