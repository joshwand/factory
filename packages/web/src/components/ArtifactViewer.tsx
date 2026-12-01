import { useEffect, useState } from "react";
import { evidenceFileUrl, getText } from "../lib/api.js";
import { PathLink } from "../lib/useRoute.js";
import { isImageArtifact, isTextArtifact } from "../lib/evidence.js";

/** Characters of a text artifact shown before the rest is left to the raw file link. */
export const MAX_ARTIFACT_CHARS = 200_000;

type State = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; text: string };

export interface ArtifactViewerProps {
  runId: number;
  /** Path relative to the evidence root. */
  path: string;
  backHref: string;
}

/** Shows one evidence file: text in a pre block, images inline, anything else as a download link. */
export function ArtifactViewer({ runId, path, backHref }: ArtifactViewerProps) {
  const rawUrl = evidenceFileUrl(runId, path);
  const isText = isTextArtifact(path);
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    if (!isText) return;
    let cancelled = false;
    setState({ kind: "loading" });
    getText(rawUrl).then(
      (text) => {
        if (!cancelled) setState({ kind: "ready", text });
      },
      (error: unknown) => {
        if (!cancelled) setState({ kind: "error", message: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [rawUrl, isText]);

  let body: React.ReactNode;
  if (isText) {
    if (state.kind === "loading") body = <p className="evidence-status">{`Loading ${path}...`}</p>;
    else if (state.kind === "error") body = <p className="evidence-error" role="alert">Could not load {path}: {state.message}</p>;
    else {
      const truncated = state.text.length > MAX_ARTIFACT_CHARS;
      body = (
        <>
          <pre className="artifact-text">{truncated ? state.text.slice(0, MAX_ARTIFACT_CHARS) : state.text}</pre>
          {truncated && (
            <p className="evidence-status">
              Showing the first {MAX_ARTIFACT_CHARS.toLocaleString("en-US")} characters. <a href={rawUrl}>Open the raw file</a> for the rest.
            </p>
          )}
        </>
      );
    }
  } else if (isImageArtifact(path)) {
    body = <img className="artifact-image" src={rawUrl} alt={path} />;
  } else {
    body = (
      <p>
        <a href={rawUrl} download>
          {`Download ${path}`}
        </a>
      </p>
    );
  }

  return (
    <section className="artifact-viewer">
      <p>
        <PathLink href={backHref}>Back</PathLink>
      </p>
      <h3 className="artifact-title">{path}</h3>
      {body}
    </section>
  );
}
