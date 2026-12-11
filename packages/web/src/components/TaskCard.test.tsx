import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { run, task } from "../lib/fixtures.js";
import { TaskCard } from "./TaskCard.js";

const card = (targetBranch: string | null | undefined) => (
  <TaskCard projectSlug="alpha" task={task({ openRun: run({ state: "implement", targetBranch }) })} />
);

describe("TaskCard target branch", () => {
  it("shows the branch the open run merges into", () => {
    expect(renderToString(card("feature/TASK-9"))).toContain("into feature/TASK-9");
  });

  it("shows nothing when the run has no stored target", () => {
    expect(renderToString(card(null))).not.toContain("into ");
  });
});

const withState = (state: string) => renderToString(<TaskCard projectSlug="alpha" task={task({ openRun: run({ state }) })} />);

describe("TaskCard run colour", () => {
  it("marks a working run with the active chip and card", () => {
    const html = withState("implement");
    expect(html).toContain("chip-active");
    expect(html).toContain("card-active");
  });

  it("keeps a queued run blue with no active card", () => {
    const html = withState("queued");
    expect(html).toContain("chip-run");
    expect(html).not.toContain("chip-active");
    expect(html).not.toContain("card-active");
  });

  it("keeps blocked and awaiting runs orange", () => {
    for (const state of ["blocked", "awaiting-human", "awaiting-plan"]) {
      const html = withState(state);
      expect(html).toContain("chip-needs-you");
      expect(html).not.toContain("card-active");
    }
  });
});

describe("TaskCard header", () => {
  it("links the task id and title without a project chip", () => {
    const html = renderToString(<TaskCard projectSlug="alpha" task={task({ taskId: "TASK-9", title: "Do the thing" })} />);
    expect(html).toContain("TASK-9");
    expect(html).toContain("Do the thing");
    expect(html).not.toContain("chip-project");
    expect(html).not.toContain(">alpha<");
  });
});
