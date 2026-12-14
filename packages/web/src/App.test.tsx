import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { APP_TITLE, App, BuildNotice, NEWER_BUILD_AUTO_MESSAGE, NEWER_BUILD_MANUAL_MESSAGE } from "./App.js";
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
});

describe("build notice", () => {
  const build = { pending: true, detectedAt: 1, autoRestart: true, restarting: false, error: null };
  const html = (b: Parameters<typeof BuildNotice>[0]["build"]) => renderToString(<BuildNotice build={b} />).replaceAll("<!-- -->", "");

  it("renders nothing without a pending build", () => {
    expect(html(null)).toBe("");
    expect(html({ ...build, pending: false })).toBe("");
  });

  it("shows a restart problem even when no build is pending", () => {
    const out = html({ ...build, pending: false, error: "the newer build failed to start" });
    expect(out).toContain("the newer build failed to start");
    expect(out).not.toContain(NEWER_BUILD_AUTO_MESSAGE);
  });

  it("says factoryd will restart when no step is running, as a status element", () => {
    const out = html(build);
    expect(out).toContain('role="status"');
    expect(out).toContain('class="build-notice"');
    expect(out).toContain(NEWER_BUILD_AUTO_MESSAGE);
  });

  it("tells the operator to run factory restart when auto-restart is off", () => {
    const out = html({ ...build, autoRestart: false });
    expect(out).toContain(NEWER_BUILD_MANUAL_MESSAGE);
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

describe("kanban board", () => {
  const twoProjects = {
    ...emptyState,
    projects: [
      project({ id: 1, slug: "alpha", statuses: ["To Do", "Up Next", "Done"], doneStatus: "Done" }),
      project({ id: 2, slug: "beta", mainPath: "/repos/beta", statuses: ["Backlog", "Next Up", "Shipped"], doneStatus: "Shipped" }),
    ],
    tasks: {
      alpha: [task({ taskId: "A-1", title: "Alpha task", status: "Up Next" }), task({ taskId: "A-2", title: "Stray task", status: "Mystery" })],
      beta: [task({ projectId: 2, taskId: "B-1", title: "Beta task", status: "Next Up" })],
    },
  };
  const render = (props: Parameters<typeof Board>[0]) => renderToString(<Board {...props} />).replaceAll("<!-- -->", "");

  it("stacks a lane per project with columns named by that project's statuses", () => {
    const html = render({ state: twoProjects, project: undefined });
    expect(html.match(/class="lane"/g)).toHaveLength(2);
    expect(html).toContain('aria-label="Up Next"');
    expect(html).toContain('aria-label="Next Up"');
    expect(html).toContain('aria-label="Shipped"');
    expect(html.indexOf('aria-label="Up Next"')).toBeLessThan(html.indexOf('aria-label="Next Up"'));
    expect(html).toContain("Other status");
    expect(html).toContain("Stray task");
  });

  it("shows one lane when filtered", () => {
    const html = render({ state: twoProjects, project: "beta" });
    expect(html.match(/class="lane"/g)).toHaveLength(1);
    expect(html).not.toContain("Alpha task");
  });

  it("says No tasks for an empty or disabled project", () => {
    const state = { ...twoProjects, projects: [project({ slug: "off", enabled: false, statuses: [], doneStatus: null, lastError: "bad" })], tasks: { off: [] } };
    const html = render({ state, project: undefined });
    expect(html).toContain("No tasks");
    expect(html).not.toContain("No factory tasks");
  });

  it("shows a priority badge for high and medium tasks only", () => {
    const tasks = ["high", "medium", "low"].map((priority, i) => task({ taskId: `P-${i + 1}`, status: "Up Next", raw: { priority } }));
    const html = render({ state: { ...twoProjects, tasks: { alpha: tasks, beta: [] } }, project: "alpha" });
    expect(html).toContain("chip-priority-high");
    expect(html).toContain("chip-priority-medium");
    expect(html).not.toContain("chip-priority-low");
    expect(html).not.toContain("Needs you first");
  });

  it("hides the stored tasks of a disabled project", () => {
    const off = project({ slug: "off", enabled: false, statuses: [], doneStatus: null, lastError: "bad" });
    const state = { ...twoProjects, projects: [off], tasks: { off: [task({ taskId: "O-1", title: "Old task", status: "To Do" })] } };
    const html = render({ state, project: undefined });
    expect(html).toContain("No tasks");
    expect(html).not.toContain("Old task");
  });

  it("builds columns from the tasks' statuses when the project's statuses are unknown", () => {
    const unknown = project({ slug: "u", statuses: [], doneStatus: null });
    const tasks = [task({ taskId: "U-2", title: "Second", status: "Done" }), task({ taskId: "U-1", title: "First", status: "To Do" })];
    const html = render({ state: { ...twoProjects, projects: [unknown], tasks: { u: tasks } }, project: undefined });
    expect(html).toContain("Status order unknown");
    expect(html.indexOf('aria-label="To Do"')).toBeLessThan(html.indexOf('aria-label="Done"'));
    expect(html).not.toContain("Other status");
  });

  it("limits the done column to 10 with a Show all control, and has a sort control", () => {
    const done = Array.from({ length: 13 }, (_, i) => task({ taskId: `D-${i + 1}`, status: "Done", title: `Done ${i + 1}`, updatedAt: i }));
    const state = { ...twoProjects, tasks: { alpha: done, beta: [] } };
    const html = render({ state, project: "alpha", sort: "updated" });
    expect(html).toContain("Show all 13");
    expect(html).not.toContain("Done 1<");
    expect(html).toContain("Done 13<");
    expect(html).toContain("Recently updated");
  });
});
