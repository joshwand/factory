import { Board } from "./components/Board.js";
import { ProjectFilter } from "./components/ProjectFilter.js";
import { RunsView } from "./components/RunsView.js";
import { useEffect, useState } from "react";
import { DEFAULT_SORT, type SortMode } from "./lib/kanban.js";
import { type Route, routeProject } from "./lib/route.js";
import { Link, useRoute } from "./lib/useRoute.js";
import { useFactoryData, useNow } from "./lib/useFactoryData.js";

export const APP_TITLE = "factory";
const CLOCK_TICK_MS = 1000;

/** Placeholder for the task page, which TASK-19 builds. */
export function TaskPagePlaceholder(props: { project: string; taskId: string }) {
  return (
    <div>
      <h2>
        {props.taskId} <span className="chip chip-project">{props.project}</span>
      </h2>
      <p>The task page is not built yet.</p>
      <Link to={{ page: "board", project: props.project }}>Back to the board</Link>
    </div>
  );
}

function Page(props: { route: Route; data: ReturnType<typeof useFactoryData>; now: number }) {
  const { route, data, now } = props;
  switch (route.page) {
    case "board":
      return <Board state={data.state} project={route.project} sort={route.sort ?? DEFAULT_SORT} />;
    case "runs":
      return <RunsView runs={data.state.runs} project={route.project} now={now} />;
    case "task":
      return <TaskPagePlaceholder project={route.project} taskId={route.taskId} />;
    case "not-found":
      return (
        <p className="error">
          No page at {route.path}. <Link to={{ page: "board" }}>Go to the board</Link>
        </p>
      );
  }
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
      <main className={route.page === "board" ? "main-wide" : undefined}>
        <Page route={route} data={data} now={now} />
      </main>
    </div>
  );
}
