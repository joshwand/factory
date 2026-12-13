import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BREADCRUMB_NAV_LABEL, Header } from "./TaskPage.js";

const html = (): string => renderToString(<Header project="alpha" taskId="TASK-9" />);

describe("task page header breadcrumbs", () => {
  it("has a breadcrumb nav with Board and project links and the task id as the current item", () => {
    const out = html();
    expect(out).toContain(`aria-label="${BREADCRUMB_NAV_LABEL}"`);
    expect(out).toMatch(/<a [^>]*href="\/"[^>]*>Board<\/a>/);
    expect(out).toMatch(/<a [^>]*href="\/p\/alpha"[^>]*>alpha<\/a>/);
    expect(out).toContain('<li aria-current="page">TASK-9</li>');
  });

  it("keeps the project name out of the title and drops the back link", () => {
    const out = html();
    expect(out).toMatch(/<h2>\s*TASK-9\s*<\/h2>/);
    expect(out).not.toContain("chip-project");
    expect(out).not.toContain("Back to the");
  });
});
