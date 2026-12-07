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
