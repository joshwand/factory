import { routePath, type Route } from "../lib/route.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { API_PREFIX, ApiError, evidenceFileUrl, getJson, getText } from "../lib/api.js";
import { PathLink, handleAppLinkClick } from "../lib/useRoute.js";
import { isImageArtifact, isTextArtifact, renderEvidenceHtml } from "../lib/evidence.js";

/** The evidence summary file at the evidence root. */
export const EVIDENCE_SUMMARY_FILE = "evidence.md";

export interface EvidenceFile {
  path: string;
  size: number;
  mtime: number;
}

interface Loaded {
  files: EvidenceFile[];
  summary: string | null;
  /** The daemon refused the run's evidence folder (a symlink replaced it). */
  rootRejected: boolean;
}

/** Shown when the daemon refused the run's evidence folder. */
export const EVIDENCE_REJECTED_NOTICE = "The evidence folder for this run is a link or resolves elsewhere, so it is not shown.";

export function EvidenceRejectedNotice() {
  return <p className="error" role="alert">{EVIDENCE_REJECTED_NOTICE}</p>;
}

/** The panel for a run with no listed files: the refusal notice when the folder was refused, else the empty line. */
export function EvidenceEmpty({ rootRejected }: { rootRejected: boolean }) {
  if (rootRejected) return <EvidenceRejectedNotice />;
  return <p className="evidence-status">This run has no evidence yet.</p>;
}

type State = { kind: "loading" } | { kind: "error"; message: string } | ({ kind: "ready"; refreshError?: string } & Loaded);

export interface EvidencePanelProps {
  taskRoute?: Extract<Route, { page: "task" }>;
  runId: number;
  /** Builds the in-app viewer URL for a text artifact path (relative to the evidence root). */
  artifactHref: (path: string) => string;
  /** Changes when the run's evidence may have changed; the evidence reloads while the old content stays visible. */
  reloadKey?: string;
}

function errorMessage(error: unknown): string {
  return error instanceof ApiError || error instanceof Error ? error.message : String(error);
}

/** Shows a run's evidence.md rendered as HTML, followed by every evidence file. */
export function EvidencePanel({ taskRoute, runId, artifactHref, reloadKey = "" }: EvidencePanelProps) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const shownRun = useRef<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    if (shownRun.current !== runId) setState({ kind: "loading" });
    shownRun.current = runId;
    (async () => {
      const listing = await getJson<{ files: EvidenceFile[]; rootRejected?: boolean }>(`${API_PREFIX}/runs/${runId}/evidence`);
      const summary = listing.files.some((f) => f.path === EVIDENCE_SUMMARY_FILE)
        ? await getText(evidenceFileUrl(runId, EVIDENCE_SUMMARY_FILE))
        : null;
      if (!cancelled) setState({ kind: "ready", files: listing.files, summary, rootRejected: listing.rootRejected === true });
    })().catch((error: unknown) => {
      if (!cancelled) setState((previous) => (previous.kind === "ready" ? { ...previous, refreshError: errorMessage(error) } : { kind: "error", message: errorMessage(error) }));
    });
    return () => {
      cancelled = true;
    };
  }, [runId, reloadKey]);

  const html = useMemo(
    () => (state.kind === "ready" && state.summary !== null ? renderEvidenceHtml(state.summary, runId, artifactHref) : null),
    [state, runId, artifactHref],
  );

  const evidence = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!taskRoute || !evidence.current) return;
    const linked = new Set<string>();
    for (const code of evidence.current.querySelectorAll("code")) {
      const ref = code.textContent ?? "";
      if (!/^s[1-9]\d*$/.test(ref) || code.closest("a,pre")) continue;
      const a = document.createElement("a");
      a.href = routePath({ ...taskRoute, run: runId, statement: ref });
      if (!linked.has(ref)) a.id = `evidence-${runId}-${ref}`;
      linked.add(ref);
      code.replaceWith(a);
      a.append(code);
    }
  });
  if (state.kind === "loading") return <p className="evidence-status">Loading evidence...</p>;
  if (state.kind === "error") return <p className="evidence-error" role="alert">Could not load evidence: {state.message}</p>;
  const refreshNotice = state.refreshError !== undefined ? <p className="error">Could not refresh: {state.refreshError}</p> : null;
  const rejectedNotice = state.rootRejected ? <EvidenceRejectedNotice /> : null;
  if (state.files.length === 0) return <>{refreshNotice}<EvidenceEmpty rootRejected={state.rootRejected} /></>;

  return (
    <section className="evidence-panel" aria-label="Evidence">
      {refreshNotice}
      {rejectedNotice}
      {html !== null && <div ref={evidence} className="evidence-markdown" onClick={handleAppLinkClick} dangerouslySetInnerHTML={{ __html: html }} />}
      <details className="evidence-files-details" open={html === null}>
        <summary>Evidence files ({state.files.length})</summary>
        <ul className="evidence-files">
          {state.files.map((file) => (
            <li key={file.path} className="evidence-file">
              {isTextArtifact(file.path) ? (
                <PathLink href={artifactHref(file.path)}>{file.path}</PathLink>
              ) : isImageArtifact(file.path) ? (
                <figure>
                  <figcaption>
                    <a href={evidenceFileUrl(runId, file.path)}>{file.path}</a>
                  </figcaption>
                  <img src={evidenceFileUrl(runId, file.path)} alt={file.path} loading="lazy" />
                </figure>
              ) : (
                <a href={evidenceFileUrl(runId, file.path)}>{file.path}</a>
              )}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}
