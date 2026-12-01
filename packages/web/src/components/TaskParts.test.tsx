import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { run } from "../lib/fixtures.js";
import type { DecisionRecord, StepRecord } from "../lib/types.js";
import { pickShownRun, taskLiveKey } from "./TaskPage.js";
import {
  DecisionHistory,
  NO_DECISIONS_MESSAGE,
  RunFacts,
  RunsList,
  StepTimeline,
  TaskDetailSections,
  stepDurationMs,
  transcriptUrl,
} from "./TaskParts.js";
import { emptyState } from "../lib/state.js";

const base = { page: "task" as const, project: "alpha", taskId: "TASK-1" };

const step = (over: Partial<StepRecord> = {}): StepRecord => ({
  id: 1,
  runId: 1,
  ordinal: 1,
  role: "implement",
  state: "done",
  startedAt: 1_000_000,
  endedAt: 1_065_000,
  model: "sonnet",
  sessionId: "sess-1",
  turns: 7,
  durationMs: null,
  costUsd: 1.5,
  exitSubtype: "success",
  error: null,
  transcriptPath: null,
  ...over,
});

describe("RunsList", () => {
  const runs = [run({ id: 10, runNumber: 1, state: "done", outcome: "merged" }), run({ id: 11, runNumber: 2, state: "implement" })];

  it("marks the shown run and links the others with ?run=", () => {
    const html = renderToString(<RunsList runs={runs} shownId={11} base={base} />);
    expect(html).toContain('href="/p/alpha/t/TASK-1?run=10"');
    expect(html).toContain('aria-current="true"');
    expect(html).toContain("current");
    expect(html).toContain("merged");
  });

  it("says when there are no runs", () => {
    expect(renderToString(<RunsList runs={[]} shownId={undefined} base={base} />)).toContain("No runs yet.");
  });
});

describe("RunFacts", () => {
  it("shows number, state, branch and cost", () => {
    const html = renderToString(<RunFacts run={run({ runNumber: 3, state: "review", branch: "factory/x", costUsd: 2.5, elapsedMs: 65_000 })} now={5_000_000} />);
    expect(html).toContain("#3");
    expect(html).toContain("review");
    expect(html).toContain("factory/x");
    expect(html).toContain("$2.50");
  });
});

describe("StepTimeline", () => {
  it("shows the transcript link, copy button and computed duration", () => {
    const html = renderToString(<StepTimeline steps={[step({ transcriptPath: "/Users/me/my dir/s.jsonl" })]} />);
    expect(html).toContain("sess-1");
    expect(html).toContain('href="file:///Users/me/my%20dir/s.jsonl"');
    expect(html).toContain("transcript");
    expect(html).toContain("Copy path");
    expect(html).toContain("1m 05s");
    expect(html).toContain("success");
  });

  it("shows no session cell content, link or button for a step without a session", () => {
    const html = renderToString(<StepTimeline steps={[step({ sessionId: null, error: "boom", exitSubtype: null })]} />);
    expect(html).not.toContain("Copy path");
    expect(html).not.toContain("file://");
    expect(html).toContain("boom");
  });

  it("prefers the recorded duration", () => {
    expect(stepDurationMs(step({ durationMs: 5000 }))).toBe(5000);
    expect(stepDurationMs(step({ endedAt: null }))).toBeNull();
    expect(transcriptUrl("/a b")).toBe("file:///a%20b");
  });
});

describe("TaskDetailSections", () => {
  it("renders criteria checked and unchecked with numbers, and keeps references", () => {
    const html = renderToString(
      <TaskDetailSections
        detail={{
          description: "Line one\nLine two",
          acceptanceCriteria: [
            { index: 1, text: "First thing", checked: true },
            { index: 2, text: "Second thing", checked: false },
          ],
          definitionOfDone: [{ index: 1, text: "Docs updated" }],
          references: ["docs/design.md"],
        }}
        detailError={null}
      />,
    );
    expect(html).toContain("Line one\nLine two");
    expect(html).toMatch(/checked=""[^>]*aria-label="First thing"|aria-label="First thing"[^>]*checked=""/);
    expect(html).not.toMatch(/checked=""[^>]*aria-label="Second thing"/);
    expect(html).toContain("#2");
    expect(html).toContain("Docs updated");
    expect(html).toContain("docs/design.md");
  });

  it("shows the detail error when detail is null", () => {
    const html = renderToString(<TaskDetailSections detail={null} detailError="task could not be read from Backlog" />);
    expect(html).toContain("task could not be read from Backlog");
  });
});

describe("DecisionHistory", () => {
  it("says No decisions yet. when empty", () => {
    expect(renderToString(<DecisionHistory decisions={[]} />)).toContain(NO_DECISIONS_MESSAGE);
  });

  it("lists kind and comment", () => {
    const decisions: DecisionRecord[] = [{ id: 1, runId: 1, kind: "send_back", comment: "Fix the tests", at: 1_000_000 }];
    const html = renderToString(<DecisionHistory decisions={decisions} />);
    expect(html).toContain("send_back");
    expect(html).toContain("Fix the tests");
  });
});

describe("run selection and live key", () => {
  const runs = [run({ id: 10, runNumber: 1 }), run({ id: 11, runNumber: 2 })];

  it("shows the requested run when it belongs to the task, else the latest", () => {
    expect(pickShownRun(runs, 10)?.id).toBe(10);
    expect(pickShownRun(runs, 99)?.id).toBe(11);
    expect(pickShownRun(runs, undefined)?.id).toBe(11);
    expect(pickShownRun([], undefined)).toBeUndefined();
  });

  it("changes when a run of this task changes and ignores other tasks", () => {
    const state = { ...emptyState, runs: [run({ id: 11, state: "implement" }), run({ id: 12, taskId: "TASK-2" })] };
    const key = taskLiveKey(state, "alpha", "TASK-1");
    const other = { ...state, runs: [state.runs[0]!, run({ id: 12, taskId: "TASK-2", state: "done" })] };
    expect(taskLiveKey(other, "alpha", "TASK-1")).toBe(key);
    const changed = { ...state, runs: [run({ id: 11, state: "review" }), state.runs[1]!] };
    expect(taskLiveKey(changed, "alpha", "TASK-1")).not.toBe(key);
    expect(taskLiveKey(emptyState, "alpha", "TASK-1")).toBe("");
  });
});
