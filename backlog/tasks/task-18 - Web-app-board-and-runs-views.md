---
id: TASK-18
title: 'Web app: board and runs views'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-11-30T07:11:04Z'
labels:
  - m3
  - web
dependencies:
  - TASK-17
references:
  - _memory/knowledgeBase/designs/factory-design.md
priority: high
ordinal: 18000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The user needs one place to see what factory is doing across projects (design section 9).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 packages/web builds to static files served by factoryd
- [ ] #2 Board view lists projects with warnings (invalid config, watcher down, auto_commit on) and their factory tasks with run state
- [ ] #3 Runs view shows active and recent runs with current step, elapsed time and cost, updating live
- [ ] #4 Verified in a browser with screenshots in notes
- [ ] #5 The board shows a prominent warning naming the branch when a project's main checkout is not on its base branch (from getMainCheckoutStatus)
- [ ] #6 The board is the landing page; runs waiting on the human (ready for review, an agent question, blocked) are highlighted
- [ ] #7 Every view spans all configured projects by default, can be filtered to one, and labels each task with its project
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Brief A (daemon, Sonnet, worktree): serve packages/web/dist at / with SPA fallback for non-/api GETs; add project field watcher ("running" | "down" | "not-watched") from WatcherManager state; add an auto-commit project warning when the project Backlog config has auto_commit true. Tests in packages/daemon and packages/core.
2. Brief B (web, Sonnet, worktree, in parallel): React board (landing page) and runs views over the existing API and /api/events SSE; project filter in the URL; project labels; highlight runs waiting on the human; warnings including main-off-base naming the branch; Vite dev proxy to factoryd that passes the Host and Origin checks and adds the token from factoryd.json. No new runtime dependencies.
3. Lead: review both diffs, merge --no-ff, full build/test/typecheck on main, verify in a browser against the real factoryd with screenshots, update systemArchitecture.md, repoStructure.md and design section 9 if needed, write the review record.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-28: brought forward ahead of the rest of m2 so dogfood runs can be reviewed in the app (user decision after the TASK-38 dogfood run). Read-only: answering agent questions inline moved to TASK-20.

2026-11-30 decision (user): the board lists every task in each project, not only factory-relevant ones. Design section 9 updated.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-11-30T06:54:05Z

---

executor: @claude (lead) with two Sonnet subagents
session: b10cd9dd-aef6-4852-86a1-4b69e49cc0ab
starting: plan written; spawning brief A (daemon) and brief B (web) in parallel

---
<!-- COMMENTS:END -->
