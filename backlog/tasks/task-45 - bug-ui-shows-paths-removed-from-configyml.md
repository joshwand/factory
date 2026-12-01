---
id: TASK-45
title: 'bug: ui shows paths removed from config.yml'
status: Pending Review
assignee:
  - '@factory'
created_date: '2026-12-01T22:00:00Z'
updated_date: '2026-12-01T22:17:19Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
app should only operate on and display paths that are in the config. I renamed a folder once and corrected it in the config, but it still shows both old and new paths in the UI.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 52186b05-fbc9-4519-bace-187f0014fcc9:
Changed: The UI showed the old path because removed projects stayed in the store as disabled rows, and `/api/projects` listed every row. The API now only lists and serves projects whose path is in the global config. `ProjectStatusRegistry` in `projects-sync.ts` records the configured paths on each sync, including projects that failed validation. `factoryd.ts` passes that into the HTTP server as a new `isProjectConfigured` option. `api-routes.ts` uses it to filter the project list, and project-by-slug lookups return 404 for unconfigured projects. That covers `/api/projects/:slug/tasks`, the task detail route and `/api/runs?project=`. With no option given, every project is shown, so existing callers behave as before. Committed as fa1860b.
Verified: I added two tests. One checks that the registry drops a path after it is removed from config. The other checks that the HTTP server hides an unconfigured project in `/api/projects` and returns 404 for it on the tasks and runs routes. The daemon typecheck is clean and the daemon test suite passes (14 files, 108 tests). I did not run the live daemon or the web UI, and I did not run the web or core test suites.
Left: Old rows and their run history stay in the SQLite store. They are hidden, not deleted, so the data comes back if the path is re-added to config. Runs listed without a project filter in `/api/runs` can still include runs from removed projects, because I only filtered the project-scoped routes. Say if you want those hidden too.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-01T22:16:26Z

---

executor: factory dc1364f
run: 4
starting: worktree

---
<!-- COMMENTS:END -->
