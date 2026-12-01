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
const SCHEME_PATTERN = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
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
  if (SCHEME_PATTERN.test(value) || value.startsWith("//")) {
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

/**
 * Renders evidence markdown to sanitized HTML. Relative links and images resolve against
 * the evidence root: text artifacts link to the in-app viewer, other files to the raw
 * evidence URL; references that escape the root and non-http(s) schemes lose their target.
 */
export function renderEvidenceHtml(markdown: string, runId: number, artifactHref: (path: string) => string): string {
  const raw = marked.parse(markdown, { async: false, gfm: true });
  const hook = (node: Element): void => {
    if (typeof node.getAttribute !== "function") return;
    if (node.tagName === "A") rewriteAttribute(node, "href", runId, artifactHref);
    else if (node.tagName === "IMG") rewriteAttribute(node, "src", runId, artifactHref);
  };
  DOMPurify.addHook("afterSanitizeAttributes", hook);
  try {
    return DOMPurify.sanitize(raw, { USE_PROFILES: { html: true } });
  } finally {
    DOMPurify.removeHook("afterSanitizeAttributes", hook);
  }
}
