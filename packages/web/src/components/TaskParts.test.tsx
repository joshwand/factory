import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { run } from "../lib/fixtures.js";
import type { DecisionRecord, QuestionRecord, ResumeRecord, StepRecord } from "../lib/types.js";
import { FeatureSection, pickShownRun, runContentKey, shownRunQuestions, taskLiveKey, taskRunsKey } from "./TaskPage.js";
import {
  DecisionHistory,
  NO_DECISIONS_MESSAGE,
  QuestionHistory,
  QuestionList,
  REPLY_COMMAND_HINT,
  ResumeNotice,
  resumeCellText,
  replyCommand,
  WAITING_FOR_REPLY_MESSAGE,
  RunFacts,
  RunsList,
  StepTimeline,
  authWarning,
  TaskDetailSections,
  stepDurationMs,
  runTimeFacts,
  transcriptUrl,
} from "./TaskParts.js";
import { formatDuration } from "../lib/format.js";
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

describe("StepTimeline running step", () => {
  it("shows a spinner chip with the elapsed time on a running step only", () => {
    const html = renderToString(
      <StepTimeline
        now={1_000_000 + 134_000}
        steps={[
          step({ id: 1, state: "done", durationMs: 5_000 }),
          step({ id: 2, ordinal: 2, state: "failed", durationMs: 7_000 }),
          step({ id: 3, ordinal: 3, state: "running", startedAt: 1_000_000, endedAt: null, durationMs: null }),
        ]}
      />,
    );
    expect(html.match(/step-spinner-chip/g)).toHaveLength(1);
    expect(html).toContain("2m 14s</span></td>");
    expect(html).toContain("status-ring");
  });
});

describe("RunFacts", () => {
  it("shows number, state, branch and cost", () => {
    const html = renderToString(<RunFacts run={run({ id: 42, runNumber: 3, state: "review", branch: "factory/x", targetBranch: "feature/TASK-9", costUsd: 2.5, elapsedMs: 65_000 })} now={5_000_000} />);
    expect(html).toContain("#3 (factory run 42)");
    expect(html).toContain("status-pill");
    expect(html).toContain("factory/x");
    expect(html).toContain("Target");
    expect(html).toContain("feature/TASK-9");
    expect(html).toContain("$2.50");
  });
});

const resume = (over: Partial<ResumeRecord> = {}): ResumeRecord => ({
  id: 1, runId: 1, role: "verify", round: 1, actor: "web", turns: 200, minutes: 90, budgetUsd: 3, at: 0, ...over,
});

describe("fix steps", () => {
  it("shows what started a fix round next to the role", () => {
    const html = renderToString(
      <StepTimeline steps={[step({ id: 1, role: "implement" }), step({ id: 2, ordinal: 2, role: "fix", fixSource: "verify" }), step({ id: 3, ordinal: 3, role: "fix", fixSource: "review" })]} />,
    );
    expect(html).toContain("fix (failed verify)");
    expect(html).toContain("fix (review)");
    expect(html).not.toContain("implement (");
  });
});

describe("resumed steps", () => {
  it("shows who gave the limits on the step the resume started, and a dash on other steps", () => {
    const html = renderToString(<StepTimeline steps={[step({ id: 1 }), step({ id: 2, ordinal: 2, resume: resume() })]} />);
    expect(html).toContain("<th>Resume</th>");
    expect(html).toContain("resumed by web: 200 turns, 90 minutes, +$3.00 run budget");
    expect(html.match(/step-resume/g)).toHaveLength(2);
  });

  it("names the actor alone when the resume gave no limits", () => {
    expect(resumeCellText(resume({ turns: null, minutes: null, budgetUsd: null, actor: "cli" }))).toBe("resumed by cli");
  });

  it("says what the latest resume did and where the run is now, and nothing for a run never resumed", () => {
    const html = renderToString(<ResumeNotice resumes={[resume({ id: 1, actor: "cli", turns: null, minutes: null, budgetUsd: null }), resume({ id: 2 })]} state="implement" />);
    expect(html).toContain("Resumed by web from the verify step with 200 turns, 90 minutes, +$3.00 run budget. The run is now implement.");
    expect(renderToString(<ResumeNotice resumes={[]} state="blocked" />)).toBe("");
    expect(renderToString(<ResumeNotice resumes={undefined} state="blocked" />)).toBe("");
  });
});

describe("StepTimeline live elapsed time", () => {
  const running = step({ state: "running", startedAt: 1_000_000, endedAt: null, durationMs: null });

  it("counts a running step from its start to now and moves as now moves", () => {
    expect(stepDurationMs(running, 1_065_000)).toBe(65_000);
    const a = renderToString(<StepTimeline steps={[running]} now={1_065_000} />);
    const b = renderToString(<StepTimeline steps={[running]} now={1_125_000} />);
    expect(a).not.toBe(b);
    expect(a).toContain(formatDuration(65_000));
    expect(b).toContain(formatDuration(125_000));
  });

  it("clamps clock skew to zero, ignores now for finished steps and shows a dash without a start or a clock", () => {
    expect(stepDurationMs(running, 900_000)).toBe(0);
    expect(stepDurationMs(step({ durationMs: 5000 }), 9_000_000)).toBe(5000);
    expect(stepDurationMs(step(), 9_000_000)).toBe(65_000);
    expect(stepDurationMs({ ...running, startedAt: null }, 1_065_000)).toBeNull();
    expect(stepDurationMs(running)).toBeNull();
  });
});

describe("StepTimeline", () => {
  it("renders steps with or without a round, as runs from before the migration have none", () => {
    const html = renderToString(<StepTimeline steps={[step({ id: 1, role: "implement" }), step({ id: 2, role: "verify", round: 2 })]} />);
    expect(html).toContain("implement");
    expect(html).toContain("verify");
  });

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

  it("warns on a step whose credential source is an API key, naming the source", () => {
    const html = renderToString(<StepTimeline steps={[step({ authSource: "ANTHROPIC_API_KEY" })]} />);
    expect(html).toContain("step-auth-warning");
    expect(html).toContain("Not the subscription login (credential source: ANTHROPIC_API_KEY)");
  });

  it("flags an unknown future credential source", () => {
    expect(authWarning(step({ authSource: "some-new-source" }))).toContain("some-new-source");
  });

  it("shows no credential warning for the subscription sources none and oauth, a null source or a payload without the field", () => {
    for (const steps of [[step({ authSource: "none" })], [step({ authSource: "oauth" })], [step({ authSource: null })], [step()]]) {
      expect(renderToString(<StepTimeline steps={steps} />)).not.toContain("step-auth-warning");
    }
  });

  it("prefers the recorded duration", () => {
    expect(stepDurationMs(step({ durationMs: 5000 }))).toBe(5000);
    expect(stepDurationMs(step({ endedAt: null }))).toBeNull();
    expect(transcriptUrl("/a b")).toBe("file:///a%20b");
    expect(transcriptUrl("/a#b/c?d.jsonl")).toBe("file:///a%23b/c%3Fd.jsonl");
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
    expect(html).toContain("Sent back");
    expect(html).toContain("Fix the tests");
  });

  it("shows how long the run had waited for the human, when it was known", () => {
    const waited: DecisionRecord[] = [{ id: 1, runId: 1, kind: "approve", comment: null, at: 1_000_000, waitedMs: 125_000 }];
    const html = renderToString(<DecisionHistory decisions={waited} />);
    expect(html).toContain("after waiting");
    expect(html).toContain("2m 05s");
    const unknown: DecisionRecord[] = [{ id: 2, runId: 1, kind: "abort", comment: null, at: 1_000_000, waitedMs: null }];
    expect(renderToString(<DecisionHistory decisions={unknown} />)).not.toContain("after waiting");
  });
});

describe("QuestionList", () => {
  const unanswered: QuestionRecord = { id: 1, stepId: 4, question: "Which <b>branch</b>?", askedAt: 1_000_000, reply: null, repliedAt: null, open: false };
  const asked: QuestionRecord = { ...unanswered, open: true };

  it("leaves closed questions out of the attention callout", () => {
    expect(renderToString(<QuestionList runId={7} runState="running" questions={[unanswered]} />)).toBe("");
  });

  it("history renders nothing for open questions", () => {
    expect(renderToString(<QuestionHistory runState="awaiting-human" questions={[asked]} />)).toBe("");
  });

  it("renders nothing without questions", () => {
    expect(renderToString(<QuestionList runId={7} runState="awaiting-human" questions={[]} />)).toBe("");
  });

  it("shows the reply and its time for an answered question", () => {
    const answered = { ...unanswered, reply: "Use main", repliedAt: 2_000_000 };
    const html = renderToString(<QuestionHistory runState="running" questions={[answered]} />);
    expect(html).not.toContain("admonition");
    expect(html).toContain("Use main");
    expect(html).toContain("Replied");
    expect(html).not.toContain(WAITING_FOR_REPLY_MESSAGE);
  });

  it("shows the waiting line, the stdin reply command for the run, the hint and a Copy button for an open question", () => {
    const html = renderToString(<QuestionList runId={7} runState="awaiting-human" questions={[asked]} />);
    expect(html).toContain(WAITING_FOR_REPLY_MESSAGE);
    expect(html).toContain("factory reply 7 -</code>");
    expect(html).toContain(REPLY_COMMAND_HINT);
    expect(html).not.toContain("&lt;your answer&gt;");
    expect(html).toContain("Copy</button>");
  });

  it("renders the question as plain text", () => {
    const html = renderToString(<QuestionList runId={7} runState="awaiting-human" questions={[asked]} />);
    expect(html).toContain("Which &lt;b&gt;branch&lt;/b&gt;?");
    expect(html).not.toContain("<b>");
  });

  it("says not answered, without a command, for an unanswered question that is not open", () => {
    for (const state of ["blocked", "awaiting-human"]) {
      const html = renderToString(<QuestionHistory runState={state} questions={[unanswered]} />);
      expect(html).toContain(`Not answered (run ${state})`);
      expect(html).not.toContain("factory reply");
      expect(html).not.toContain("Copy");
    }
  });
});

/** Finds the first button element in a rendered React element tree. */
describe("shownRunQuestions", () => {
  const q: QuestionRecord = { id: 1, stepId: 4, question: "q", askedAt: 1, reply: null, repliedAt: null, open: true };
  const data = { run: run({ id: 10 }), steps: [], findings: [], decisions: [], questions: [q] };

  it("returns the questions only for the run that is shown", () => {
    expect(shownRunQuestions(10, data)).toEqual([q]);
    expect(shownRunQuestions(11, data)).toEqual([]);
    expect(shownRunQuestions(undefined, data)).toEqual([]);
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

describe("run time on the task page", () => {
  const waiting = run({ state: "awaiting-human", createdAt: 1_000, elapsedMs: 0 });
  it("ticks from the claim while a step is running", () => {
    expect(runTimeFacts(waiting, [step({ state: "running", endedAt: null })], 11_000)).toEqual({ label: "Elapsed", ms: 10_000 });
  });

  it("stops at the latest step end when no step runs", () => {
    const steps = [step({ endedAt: 20_000 }), step({ endedAt: 77_000 })];
    expect(runTimeFacts(waiting, steps, 999_999_999)).toEqual({ label: "Run time", ms: 76_000 });
    const html = renderToString(<RunFacts run={waiting} now={999_999_999} steps={steps} />);
    expect(html).toContain("Run time");
    expect(html).toContain("1m 16s");
  });

  it("uses the server's figure for a finished run and nothing while steps are unknown", () => {
    expect(runTimeFacts(run({ state: "done", elapsedMs: 5_000 }), undefined, 1).ms).toBe(5_000);
    expect(runTimeFacts(waiting, undefined, 1).ms).toBeNull();
  });
});

describe("reload keys", () => {
  const state = { ...emptyState, runs: [run({ id: 11, state: "implement", costUsd: 1 })], highestStepId: { 11: 5 } };
  it("task key ignores cost, step and update changes but follows state and added runs", () => {
    const key = taskRunsKey(state, "alpha", "TASK-1");
    expect(taskRunsKey({ ...state, runs: [run({ id: 11, state: "implement", costUsd: 2, updatedAt: 9 })], highestStepId: { 11: 6 } }, "alpha", "TASK-1")).toBe(key);
    expect(taskRunsKey({ ...state, runs: [run({ id: 11, state: "review" })] }, "alpha", "TASK-1")).not.toBe(key);
    expect(taskRunsKey({ ...state, runs: [...state.runs, run({ id: 12 })] }, "alpha", "TASK-1")).not.toBe(key);
  });

  it("content key follows the run's state and highest step id", () => {
    expect(runContentKey(state, 11, "x")).toBe("implement:5");
    expect(runContentKey({ ...state, highestStepId: { 11: 6 } }, 11, "x")).toBe("implement:6");
    expect(runContentKey(emptyState, 11, "review")).toBe("review:0");
  });
});

describe("FeatureSection", () => {
  it("shows the feature branch and each subtask with its status", () => {
    const html = renderToString(<FeatureSection project="alpha" featureBranch="feature/TASK-P" subtasks={[{ id: "TASK-P.1", title: "First", status: "Done" }]} />);
    expect(html).toContain("feature/TASK-P");
    expect(html).toContain("TASK-P.1");
    expect(html).toContain("First");
    expect(html).toContain("Done");
  });

  it("renders nothing for a task without subtasks or feature branch", () => {
    expect(renderToString(<FeatureSection project="alpha" featureBranch={null} subtasks={[]} />)).toBe("");
  });
});
