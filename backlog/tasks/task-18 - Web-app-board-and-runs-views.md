---
id: TASK-18
title: 'Web app: board and runs views'
status: Pending Review
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-11-30T07:15:26Z'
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

## Review record (2026-11-30)

### 1. Branch and commits
All merged to main with --no-ff: claim 799b358; brief A daemon side f39bd87 (merge b7ce601); brief B web UI c6dd1ef (merge fd8556d); review fixes 6642f99, a174718, bab350c (merge 04a4f5b); docs and decisions ac51d1d, 62e043b. Agent worktrees still exist until the record is accepted.

### 2. What changed for the user
- `factory open` now lands on the web app. `/` is the board; `/p/<slug>` filters it to one project; `/runs` (and `/runs?project=<slug>`) is the runs view. `/p/<slug>/t/<TASK-ID>` is a stub page until TASK-19.
- The board shows every task in every project (user decision), sorted by task number, with project label, status, hold and open run. Runs in awaiting-human or blocked are orange and gathered in a "Needs you" strip at the top.
- Project warnings: disabled config with the error, watcher down with its reason, not watched, Backlog auto_commit on, main checkout off base naming the branch. They update live.
- The runs view shows project, task and run number, state, current step, elapsed time (ticking) and cost.
- After a factoryd restart the page shows "Run `factory open` to sign in again" and recovers by itself once you do.
- `pnpm --filter @factory/web dev` proxies /api to the running factoryd with its token.
- API: `/api/projects` items gain `watcher` ("running" | "down" | "not-watched"); `/api/events` gains `event: project`. Store rows for projects removed from config.yml are now set disabled.

### 3. Evidence per criterion
Screenshots are in _memory/knowledgeBase/evidence/TASK-18/ (taken with Playwright headless Chromium, because the chrome-devtools MCP connection timed out).
- AC1 (static files served by factoryd): static.test.ts (SPA fallback, content types, HEAD, traversal and symlink escapes, token-free static, Host check, missing dist 404). Live: the real factoryd at 127.0.0.1:4747 serves the board (board-real.png).
- AC2 (projects, warnings, tasks with run state): scratch factoryd with an invalid project, an auto_commit project with main on feature-x, and a broken watcher: board-warnings-and-live-hold.png and watcher-down-live.png. Tests: projects-sync.test.ts (auto-commit set and cleared, cleared when disabled, removed rows disabled), manager.test.ts statusOf, App.test.tsx alerts.
- AC3 (runs view with step, elapsed, cost, live): runs-real.png shows run 1 (awaiting-human, implement, $0.29). Live updates were checked in the browser without reloads: a task status edit and the hold it caused appeared, the watcher going down and coming back, and recovery after a factoryd restart once signed in again (after-factoryd-restart.png). Not checked live: run and step messages from an actual run (no run happened during the check); covered by "step messages" and reducer tests in lib.test.ts.
- AC4 (browser with screenshots): the files above.
- AC5 (main off base warning naming the branch): board-warnings-and-live-hold.png: 'Main checkout is on branch "feature-x", not base branch "main"'.
- AC6 (board is landing, waiting runs highlighted): board-real.png shows TASK-38 run 1 in "Needs you" and an orange card.
- AC7 (all projects, filter, project labels): scratch board shows alpha and broken together; the project select and /p/<slug> filter; every card and row carries the slug badge. App.test.tsx covers filtered rendering.
- DoD1: systemArchitecture.md (HTTP API, Web app, Project sync, Config entries) and repoStructure.md updated.
- DoD2: design section 9 updated for the board listing every task (user, 2026-11-30). No other deviation.
- DoD3: full run on main at 04a4f5b: `core Tests 164 passed | 2 skipped (166)`, `daemon Tests 74 passed (74)`, `web Tests 36 passed (36)`; `pnpm typecheck` clean; `pnpm -r build` clean. Dev proxy checked live: 200 before and after a factoryd restart, 403 for a foreign Origin, 200 for its own.

### 4. Changes nobody asked for
- Removed projects are set disabled in the store (review finding: they showed a permanent "not watched" warning).
- Dev proxy refuses foreign Origins (review finding: it would otherwise let any site act through it once TASK-20 adds POST routes).
- Cache headers on static files; `event: project` SSE messages.

### 5. Deviations and open questions
- Agent questions are not a run state yet, so "Needs you" covers awaiting-human and blocked only; TASK-33 must add its state to NEEDS_HUMAN_STATES in packages/web/src/lib/runs.ts.
- Known gap: a change to a project's Backlog config (auto_commit) or factory.yml shows only after a config.yml change or factoryd restart, because nothing watches those files.

### 6. Review done
An Opus reviewer read the merged diff (799b358..fd8556d). It found no way to escape the dist folder, skip Host/Origin checks or reach /api without the token. It reported 10 defects; all were fixed by a Sonnet fix agent and re-verified live, except the per-project config reload, recorded above as a known gap. The lead reviewed every agent diff before merging.

### 7. Open items
- One flaky run of projects-sync.test.ts "re-syncs when config.yml changes" was seen by the fix agent (a file watcher timing); it passed on rerun and in every full run.
- The stream reconnect wiring inside useFactoryData has no component test (logic in stream.ts is unit tested; behavior was checked live).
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
