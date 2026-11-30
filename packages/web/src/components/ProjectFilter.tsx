import { type Route, routeProject, withRouteProject } from "../lib/route.js";
import { navigate } from "../lib/useRoute.js";

const ALL_PROJECTS = "";

/** Select that narrows the current view to one project, or back to all. */
export function ProjectFilter(props: { route: Route; slugs: string[] }) {
  const selected = routeProject(props.route) ?? ALL_PROJECTS;
  return (
    <label className="filter">
      Project{" "}
      <select
        value={selected}
        onChange={(event) => navigate(withRouteProject(props.route, event.target.value || undefined))}
      >
        <option value={ALL_PROJECTS}>All projects</option>
        {props.slugs.map((slug) => (
          <option key={slug} value={slug}>
            {slug}
          </option>
        ))}
      </select>
    </label>
  );
}
