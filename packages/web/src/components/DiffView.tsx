import { useEffect, useRef, useState } from "react";
import { API_PREFIX, ApiError, getJson } from "../lib/api.js";
import { type DiffFile, type DiffFileStat, parseDiff } from "../lib/diff.js";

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
  files: DiffFileStat[];
  unified: string;
}

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; files: DiffFile[]; matched: boolean; refreshError?: string };

export const UNMATCHED_FILE_LIST_MESSAGE = "The server's file list could not be matched to the diff, so file names and counts below are read from the diff text and may be incomplete.";

export interface DiffViewProps {
  runId: number;
  /** Changes when the run's diff may have changed; the diff reloads while the old one stays visible. */
  reloadKey?: string;
  /** True once the run is merged: its branch is deleted on purpose, so a failed reload keeps the diff already shown without an error. */
  branchRemoved?: boolean;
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

function modeLabel(file: DiffFile): string | null {
  return file.modeChange ? `mode ${file.modeChange.from} -> ${file.modeChange.to}` : null;
}

/** One file's collapsible block; the hunk rows are only built once the block is open. */
export function DiffFileBlock(props: { file: DiffFile; index: number }) {
  const { file, index } = props;
  const [open, setOpen] = useState(lineCount(file) <= AUTO_COLLAPSE_LINES);
  const mode = modeLabel(file);
  return (
    <details id={fileAnchor(index)} className="diff-file" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>
        <span className="diff-file-name">{fileLabel(file)}</span>{" "}
        <span className={`diff-status-tag diff-status-${file.status}`}>{file.status}</span>{" "}
        <span className="diff-count-add">+{file.additions}</span> <span className="diff-count-del">-{file.deletions}</span>
        {mode !== null && <> <span className="diff-mode">{mode}</span></>}
      </summary>
      {open && file.status === "binary" && <p className="diff-status">Binary file not shown.</p>}
      {open && mode !== null && file.hunks.length === 0 && file.status !== "binary" && <p className="diff-status">File mode changed: {mode}.</p>}
      {open &&
        file.hunks.map((hunk) => (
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
  );
}

/** Shows a run's diff against its merge base: a file list, then each file's hunks. */
export function DiffView({ runId, reloadKey = "", branchRemoved = false }: DiffViewProps) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const shownRun = useRef<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    if (shownRun.current !== runId) setState({ kind: "loading" });
    shownRun.current = runId;
    getJson<DiffResponse>(`${API_PREFIX}/runs/${runId}/diff`).then(
      (diff) => {
        if (!cancelled) setState({ kind: "ready", ...parseDiff(diff.unified, diff.files) });
      },
      (error: unknown) => {
        if (cancelled) return;
        setState((previous) => {
          if (previous.kind !== "ready") return { kind: "error", message: describeError(error) };
          return branchRemoved ? previous : { ...previous, refreshError: describeError(error) };
        });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [runId, reloadKey, branchRemoved]);

  const files = state.kind === "ready" ? state.files : [];

  if (state.kind === "loading") return <p className="diff-status">Loading diff...</p>;
  if (state.kind === "error") return <p className="diff-error" role="alert">{state.message}</p>;
  const refreshNotice = state.refreshError !== undefined ? <p className="error">Could not refresh: {state.refreshError}</p> : null;
  if (files.length === 0) return <>{refreshNotice}<p className="diff-status">This run has no changes.</p></>;

  return (
    <section className="diff-view" aria-label="Diff">
      {refreshNotice}
      {state.kind === "ready" && !state.matched && <p className="warning">{UNMATCHED_FILE_LIST_MESSAGE}</p>}
      <ul className="diff-file-list">
        {files.map((file, index) => (
          <li key={`${index}:${file.oldPath}:${file.newPath}`}>
            <a href={`#${fileAnchor(index)}`}>{fileLabel(file)}</a>{" "}
            <span className={`diff-status-tag diff-status-${file.status}`}>{file.status}</span>{" "}
            <span className="diff-count-add">+{file.additions}</span> <span className="diff-count-del">-{file.deletions}</span>
          </li>
        ))}
      </ul>
      {files.map((file, index) => (
        <DiffFileBlock key={`${index}:${file.oldPath}:${file.newPath}`} file={file} index={index} />
      ))}
    </section>
  );
}
