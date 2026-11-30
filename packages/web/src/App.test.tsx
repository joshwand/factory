import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { APP_TITLE, App, TaskPagePlaceholder } from "./App.js";
import { Board } from "./components/Board.js";
import { RunsView } from "./components/RunsView.js";
import { project, run, task } from "./lib/fixtures.js";
import { emptyState } from "./lib/state.js";

describe("app shell", () => {
  it("renders the title, navigation and filter", () => {
    const html = renderToString(<App />);
    expect(html).toContain(APP_TITLE);
    expect(html).toContain("Board");
    expect(html).toContain("All projects");
  });

  it("renders the task page placeholder with a link back", () => {
    const html = renderToString(<TaskPagePlaceholder project="alpha" taskId="TASK-3" />);
    expect(html).toContain("not built yet");
    expect(html).toContain('href="/p/alpha"');
  });
});

describe("board", () => {
  const state = {
    ...emptyState,
    projects: [
      project({
        slug: "alpha",
        warnings: [{ projectId: 1, kind: "main-off-base", message: "main is on branch feature/x, not main", updatedAt: 1 }],
      }),
      project({ id: 2, slug: "beta", enabled: false, lastError: "bad yaml", watcher: "down" }),
    ],
    tasks: {
      alpha: [
        task({ taskId: "A-1", title: "Waiting task", openRun: run({ state: "awaiting-human", currentStepRole: "review" }) }),
        task({
          taskId: "A-2",
          title: "Held task",
          hold: { projectId: 1, taskId: "A-2", kind: "unmet-dependencies", message: "waits on A-1", details: null, updatedAt: 1 },
        }),
      ],
      beta: [],
    },
  };

  it("shows warnings, the Needs you strip, highlighted cards and holds across projects", () => {
    const html = renderToString(<Board state={state} project={undefined} />).replaceAll("<!-- -->", "");
    expect(html).toContain("main is on branch feature/x, not main");
    expect(html).toContain("Project disabled: bad yaml");
    expect(html).toContain("Watcher is down");
    expect(html).toContain("Needs you (1)");
    expect(html).toContain("card-needs-you");
    expect(html).toContain("step: review");
    expect(html).toContain("Held (unmet-dependencies): waits on A-1");
    expect(html).toContain('href="/p/alpha/t/A-1"');
  });

  it("filters to one project", () => {
    const html = renderToString(<Board state={state} project="beta" />);
    expect(html).toContain("Project disabled");
    expect(html).not.toContain("Waiting task");
    expect(renderToString(<Board state={state} project="gone" />)).toContain("No project named gone");
  });
});

describe("runs view", () => {
  it("shows project, task, state, step, ticking elapsed time and cost", () => {
    const runs = [run({ id: 1, createdAt: 1000, costUsd: 1.5, state: "awaiting-human" }), run({ id: 2, projectSlug: "beta", state: "done", elapsedMs: 60_000 })];
    const html = renderToString(<RunsView runs={runs} project={undefined} now={66_000} />);
    expect(html).toContain("1m 05s");
    expect(html).toContain("$1.50");
    expect(html).toContain("beta");
    expect(html).toContain("row-needs-you");
  });

  it("applies the project filter", () => {
    const runs = [run({ id: 1 }), run({ id: 2, projectSlug: "beta", taskId: "B-7" })];
    expect(renderToString(<RunsView runs={runs} project="beta" now={0} />)).not.toContain("TASK-1");
  });
});
