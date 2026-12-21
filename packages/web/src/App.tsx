import { Board } from "./components/Board.js";
import { ProjectFilter } from "./components/ProjectFilter.js";
import { TaskPage } from "./components/TaskPage.js";
import { RunsView } from "./components/RunsView.js";
import { useEffect, useState } from "react";
import { DEFAULT_SORT, type SortMode } from "./lib/kanban.js";
import type { BuildStatus } from "./lib/types.js";
import { type Route, routeProject } from "./lib/route.js";
import { APP_TITLE, pageTitle } from "./lib/pageTitle.js";
import { Link, useRoute } from "./lib/useRoute.js";
import { useFactoryData, useNow } from "./lib/useFactoryData.js";

export { APP_TITLE };
const CLOCK_TICK_MS = 1000;

function Page(props: { route: Route; data: ReturnType<typeof useFactoryData>; now: number }) {
  const { route, data, now } = props;
  switch (route.page) {
    case "board":
      return <Board state={data.state} project={route.project} sort={route.sort ?? DEFAULT_SORT} onReplied={data.refreshTasks} />;
    case "runs":
      return <RunsView runs={data.state.runs} project={route.project} now={now} />;
    case "task":
      return <TaskPage key={`${route.project}/${route.taskId}`} route={route} state={data.state} now={now} />;
    case "not-found":
      return (
        <p className="error">
          No page at {route.path}. <Link to={{ page: "board" }}>Go to the board</Link>
        </p>
      );
  }
}

/** Shown while a newer build waits and factoryd will restart itself when no step is running. */
export const NEWER_BUILD_AUTO_MESSAGE = "A newer build is on disk. factoryd will restart when no step is running.";
/** Shown while a newer build waits and the global config turned auto-restart off. */
export const NEWER_BUILD_MANUAL_MESSAGE = "A newer build is on disk. Auto-restart is off; run `factory restart`.";

/** The notice under the topbar while a newer build waits; nothing otherwise. */
export function BuildNotice(props: { build: BuildStatus | null }) {
  const { build } = props;
  if (!build?.pending && !build?.error) return null;
  return (
    <div className="build-notice" role="status">
      {build.pending ? (build.autoRestart ? NEWER_BUILD_AUTO_MESSAGE : NEWER_BUILD_MANUAL_MESSAGE) : null}
      {build.error ? ` Automatic restart problem: ${build.error}` : null}
    </div>
  );
}

export function App() {
  const route = useRoute();
  const project = routeProject(route);
  const data = useFactoryData(project);
  const now = useNow(CLOCK_TICK_MS);
  const slugs = data.state.projects?.map((p) => p.slug) ?? [];
  // The board's last sort, so the Board link returns to it from other pages.
  const [boardSort, setBoardSort] = useState<SortMode>(DEFAULT_SORT);
  useEffect(() => {
    if (route.page === "board") setBoardSort(route.sort ?? DEFAULT_SORT);
  }, [route]);
  const title = pageTitle(route, data.state);
  useEffect(() => {
    document.title = title;
  }, [title]);
  const sortPart = boardSort === DEFAULT_SORT ? {} : { sort: boardSort };
  return (
    <div className="app">
      <header className="topbar">
        <h1>{APP_TITLE}</h1>
        <nav>
          <Link to={project === undefined ? { page: "board", ...sortPart } : { page: "board", project, ...sortPart }}>Board</Link>
          <Link to={project === undefined ? { page: "runs" } : { page: "runs", project }}>Runs</Link>
        </nav>
        <ProjectFilter route={route} slugs={slugs} />
      </header>
      {data.error ? (
        <div className="error-banner" role="alert">
          {data.error}
        </div>
      ) : null}
      <BuildNotice build={data.state.build} />
      <main className={route.page === "board" ? "main-wide" : route.page === "task" ? "main-task" : undefined}>
        <Page route={route} data={data} now={now} />
      </main>
    </div>
  );
}
