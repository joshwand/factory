import { useEffect, useMemo, useState } from "react";
import { API_PREFIX, ApiError, getJson } from "../lib/api.js";
import { type DiffFile, parseUnifiedDiff } from "../lib/diff.js";

/** A file with more diff lines than this starts collapsed. */
export const AUTO_COLLAPSE_LINES = 400;

/** Readable explanations for the 409 codes the diff route returns. */
export const DIFF_CONFLICT_MESSAGES: Readonly<Record<string, string>> = {
  "branch-missing": "The run branch no longer exists, for example because it was merged and deleted, so there is no diff to show.",
  "project-unavailable": "The project is unavailable, so the diff cannot be computed.",
  "base-branch-missing": "The base branch no longer exists, so the diff cannot be computed.",
};

const HTTP_CONFLICT = 409;

interface DiffResponse {
  mergeBase: string;
  files: { path: string; status: string; added: number; deleted: number }[];
  unified: string;
}

type State = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ready"; files: DiffFile[] };

export interface DiffViewProps {
  runId: number;
}

function describeError(error: unknown): string {
  if (error instanceof ApiError && error.status === HTTP_CONFLICT) {
    return DIFF_CONFLICT_MESSAGES[error.code ?? ""] ?? `The diff is unavailable (${error.code ?? "conflict"}).`;
  }
  return error instanceof Error ? error.message : String(error);
}

function fileAnchor(index: number): string {
  return `diff-file-${index}`;
}

function fileLabel(file: DiffFile): string {
  return file.status === "renamed" ? `${file.oldPath} -> ${file.newPath}` : file.newPath;
}

function lineCount(file: DiffFile): number {
  return file.hunks.reduce((total, hunk) => total + hunk.lines.length, 0);
}

const LINE_PREFIX = { add: "+", del: "-", context: " ", meta: "" } as const;

/** Shows a run's diff against its merge base: a file list, then each file's hunks. */
export function DiffView({ runId }: DiffViewProps) {
  const [state, setState] = useState<State>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ kind: "loading" });
    getJson<DiffResponse>(`${API_PREFIX}/runs/${runId}/diff`).then(
      (diff) => {
        if (!cancelled) setState({ kind: "ready", files: parseUnifiedDiff(diff.unified) });
      },
      (error: unknown) => {
        if (!cancelled) setState({ kind: "error", message: describeError(error) });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [runId]);

  const files = useMemo(() => (state.kind === "ready" ? state.files : []), [state]);

  if (state.kind === "loading") return <p className="diff-status">Loading diff...</p>;
  if (state.kind === "error") return <p className="diff-error" role="alert">{state.message}</p>;
  if (files.length === 0) return <p className="diff-status">This run has no changes.</p>;

  return (
    <section className="diff-view" aria-label="Diff">
      <ul className="diff-file-list">
        {files.map((file, index) => (
          <li key={`${file.oldPath}:${file.newPath}`}>
            <a href={`#${fileAnchor(index)}`}>{fileLabel(file)}</a>{" "}
            <span className={`diff-status-tag diff-status-${file.status}`}>{file.status}</span>{" "}
            <span className="diff-count-add">+{file.additions}</span> <span className="diff-count-del">-{file.deletions}</span>
          </li>
        ))}
      </ul>
      {files.map((file, index) => (
        <details key={`${file.oldPath}:${file.newPath}`} id={fileAnchor(index)} className="diff-file" open={lineCount(file) <= AUTO_COLLAPSE_LINES}>
          <summary>
            <span className="diff-file-name">{fileLabel(file)}</span>{" "}
            <span className={`diff-status-tag diff-status-${file.status}`}>{file.status}</span>{" "}
            <span className="diff-count-add">+{file.additions}</span> <span className="diff-count-del">-{file.deletions}</span>
          </summary>
          {file.status === "binary" && <p className="diff-status">Binary file not shown.</p>}
          {file.hunks.map((hunk) => (
            <table key={hunk.header} className="diff-hunk">
              <tbody>
                <tr className="diff-line diff-line-hunk">
                  <td colSpan={3}>{hunk.header}</td>
                </tr>
                {hunk.lines.map((line, i) => (
                  <tr key={i} className={`diff-line diff-line-${line.kind}`}>
                    <td className="diff-no">{line.oldNo ?? ""}</td>
                    <td className="diff-no">{line.newNo ?? ""}</td>
                    <td className="diff-text">
                      {LINE_PREFIX[line.kind]}
                      {line.text}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ))}
        </details>
      ))}
    </section>
  );
}
