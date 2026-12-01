---
id: TASK-45
title: 'bug: ui shows paths removed from config.yml'
status: Done
assignee:
  - '@factory'
created_date: '2026-12-01T22:00:00Z'
updated_date: '2026-12-01T23:19:07Z'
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

Evidence (live demo, 2026-12-01):
I ran main (83c026f) and the fix (fa1860b) as two separate factoryd instances with their own homes against one throwaway project, renamed its folder, and changed the path in config.yml. Full write-up: [live-demo.md](../../_memory/knowledgeBase/evidence/TASK-45/live-demo.md).

Before the fix, the board shows the removed path as a disabled project next to the new one:
![before](../../_memory/knowledgeBase/evidence/TASK-45/before-board.png)

After the fix, only the configured project appears on the board and in the project picker:
![after](../../_memory/knowledgeBase/evidence/TASK-45/after-board.png)

API on the fix: /api/projects lists only new-name; /api/projects/old-name/tasks and /api/runs?project=old-name return 404 (main returns 200). Output: [api-before-after.txt](../../_memory/knowledgeBase/evidence/TASK-45/api-before-after.txt).

Tests on fa1860b: typecheck clean; web 150, core 194 (2 skipped), daemon 108 tests pass. Output: [tests-fa1860b.txt](../../_memory/knowledgeBase/evidence/TASK-45/tests-fa1860b.txt).

Found during the demo: opening /p/old-name on the fix shows "No project named old-name" plus a misleading "Live updates stopped (the session may have expired...)" banner, because the events stream returns 404 for an unknown project. Main does the same for any made-up project name, so the fix did not cause it ([screenshot](../../_memory/knowledgeBase/evidence/TASK-45/before-unknown-project-url.png)).

Not shown: runs from removed projects in the unfiltered Runs list (the demo project had no runs), and re-adding the old path.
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

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The web app and API now show only projects whose path is in config.yml. Projects removed from config stay in the SQLite store but are hidden from /api/projects, and their tasks, task detail and project-filtered runs routes return 404. Merged to main as a1ff716 (factory run 4, commit fa1860b). Verified with a live before/after demo of a renamed project folder (screenshots and API output in _memory/knowledgeBase/evidence/TASK-45) and on main after the merge: build and typecheck clean, web 152, core 230 (2 skipped), daemon 115 tests pass. Left open: the unfiltered runs list can still include runs from removed projects, and an unknown project URL shows a misleading 'session may have expired' banner (existing behavior, not caused by this change).
<!-- SECTION:FINAL_SUMMARY:END -->
