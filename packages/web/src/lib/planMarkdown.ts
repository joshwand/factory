import DOMPurify from "dompurify";
import { Marked } from "marked";
import { ALLOWED_URI_REGEXP, FORBIDDEN_ATTRIBUTES, FORBIDDEN_TAGS } from "./evidence.js";

const EXTERNAL_REL = "noopener noreferrer";
const EXTERNAL_TARGET = "_blank";
const HTML_ESCAPES: Readonly<Record<string, string>> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const HTML_SPECIAL_CHARS = /[&<>"']/g;

function escapeHtml(text: string): string {
  return text.replace(HTML_SPECIAL_CHARS, (ch) => HTML_ESCAPES[ch]!);
}

/** A separate parser so the global `marked` used for evidence keeps its own settings. Raw HTML in the source is shown as text. */
const planMarked = new Marked({
  gfm: true,
  breaks: true,
  async: false,
  renderer: {
    html: ({ text }) => escapeHtml(text),
  },
});

function planHook(node: Element): void {
  if (typeof node.getAttribute !== "function") return;
  if (node.tagName === "IMG") {
    node.removeAttribute("src");
  } else if (node.tagName === "A") {
    const href = node.getAttribute("href");
    if (href === null) return;
    if (/^https?:\/\//i.test(href)) {
      node.setAttribute("target", EXTERNAL_TARGET);
      node.setAttribute("rel", EXTERNAL_REL);
    } else if (!href.startsWith("#")) node.removeAttribute("href");
  }
}

/** Renders plan markdown to sanitized HTML. Raw HTML in the plan is shown as text; images lose their source; only http(s) links keep their target. */
export function renderPlanHtml(markdown: string): string {
  const raw = planMarked.parse(markdown, { async: false });
  DOMPurify.addHook("afterSanitizeAttributes", planHook);
  try {
    return DOMPurify.sanitize(raw, { USE_PROFILES: { html: true }, ALLOWED_URI_REGEXP, FORBID_TAGS: [...FORBIDDEN_TAGS], FORBID_ATTR: [...FORBIDDEN_ATTRIBUTES] });
  } finally {
    DOMPurify.removeHook("afterSanitizeAttributes", planHook);
  }
}
