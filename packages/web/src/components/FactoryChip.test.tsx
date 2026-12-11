import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { run, task } from "../lib/fixtures.js";
import { TaskCard } from "./TaskCard.js";
import { Header } from "./TaskPage.js";
import type { TaskResponse } from "../lib/types.js";

const card = (assignees: string[], withRun = false) =>
  renderToString(<TaskCard projectSlug="alpha" task={task({ assignees, openRun: withRun ? run({ state: "implement" }) : null })} />);

describe("TaskCard @factory chip", () => {
  it("shows for @factory, alone or with others", () => {
    expect(card(["@factory"])).toContain("chip-factory");
    expect(card(["@alice", "@factory"])).toContain("@factory</span>");
  });

  it("is absent for no assignees, other assignees, or @Factory", () => {
    for (const a of [[], ["@alice"], ["@Factory"]]) expect(card(a)).not.toContain("chip-factory");
  });

  it("shows with and without an open run", () => {
    expect(card(["@factory"], true)).toContain("chip-factory");
    expect(card(["@factory"], false)).toContain("chip-factory");
  });
});

describe("task page header @factory chip", () => {
  const header = (assignees: string[]) =>
    renderToString(<Header project="alpha" taskId="TASK-1" task={{ task: task({ assignees }), hold: null } as unknown as TaskResponse} />);

  it("shows only when assigned to @factory", () => {
    expect(header(["@factory"])).toContain("chip-factory");
    expect(header(["@alice"])).not.toContain("chip-factory");
  });
});
