---
id: TASK-18
title: 'Web app: board and runs views'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-11-30T07:42:22Z'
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

## Round 2: kanban and sorting (user, 2026-11-30)

Decisions: the board becomes a kanban that replaces the card grid; one lane per project, columns from that project's own Backlog statuses in config order (a status not in the list gets its own column at the end); sort options Backlog order (default), priority then number, recently updated, needs you first, chosen in the board and kept in the URL; the Done column (the project's statusMap done status) shows the 10 most recently updated with a "show all N" link; "No factory tasks" becomes "No tasks". Work on a branch, merged only after approval.

Verification plan:
- Columns follow each project's statuses: unit test on the grouping function with two projects whose status names differ; screenshot of the real factory lane and a scratch project with different status names (for example "Next Up") side by side.
- Unknown status column: unit test; scratch task with a status not in the list (set by editing a test fixture only, since the CLI refuses unknown statuses; if it cannot be produced live, say so).
- Sorting: unit test per sort mode (ordinal with nulls last and ties by number; priority high to none; updatedAt; needs-you first); screenshots of the real board in each mode; sort survives reload via the URL.
- Done column limit: unit test (10 newest, link shows N); screenshot of the real board with about 30 Done tasks, collapsed and expanded.
- Needs you, warnings, holds, filter and live updates still work: existing tests pass; re-run the live recording on the kanban (task status edit moves a card between columns without reload).
- No regressions: runs view, task stub page, project filter; full build, test and typecheck.
- Edge cases: empty project, disabled project ("No tasks"), narrow window (columns scroll sideways), many columns.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
# Review: TASK-18 board and runs views

## 1. How to review

- **Merge state**: already on main. This breaks the rule that work stays on a branch until you approve (added to workingAgreements.md afterwards). Code merges: b7ce601 (daemon side), fd8556d (web app), 04a4f5b (review fixes). Docs and evidence: ac51d1d, 62e043b, 330e558, 88d2119.
- **See the code diff**: `git diff 799b358 04a4f5b -- packages`
- **Try it**: factoryd is running on this build. Run `node packages/daemon/dist/cli.js open` from the repo, or open `http://127.0.0.1:4747/?token=...` as printed by `open --print`.
- **Dev mode**: `pnpm --filter @factory/web dev` serves the app with hot reload and proxies `/api` to the running factoryd.

## 2. What changed for you

**The board is the landing page.** `factory open` now opens the web app instead of a 404. The board lists every project and every task in it, sorted by task number. Each card shows the task's project, its status, any hold and its open run. Runs waiting on you are orange and also collected in the "Needs you" strip at the top. "Waiting on you" means the run states awaiting-human and blocked.

![Board against the real factoryd: run 1 of TASK-38 in Needs you](../../_memory/knowledgeBase/evidence/TASK-18/board-real.png)

**Project warnings.** Each project shows a warning when:

- its config is invalid (the project is disabled; the error is shown);
- its Backlog watcher is down (with the reason);
- it is not being watched;
- Backlog `auto_commit` is on;
- its main checkout is off the base branch (naming the branch).

These were checked on a scratch factoryd with two throwaway projects: `alpha`, which has auto_commit on and its main checkout on branch `feature-x`, and `broken`, whose factory.yml is invalid. The card shows a hold that appeared after the task was moved to In Progress by hand.

![Warnings on the scratch board](../../_memory/knowledgeBase/evidence/TASK-18/board-warnings-and-live-hold.png)

**Live updates.** The board and runs view update without a reload when tasks, runs, steps or project warnings change. When factoryd restarts it issues a new token, so the page asks you to run `factory open`. Once you have, the page reconnects by itself. The recording below shows this with captions. Its 30-second wait for the reconnect is cut; the full recording is [live-updates-full.mp4](../../_memory/knowledgeBase/evidence/TASK-18/live-updates-full.mp4).

![Live updates: task edit, watcher down and back, factoryd restart and sign-in](../../_memory/knowledgeBase/evidence/TASK-18/live-updates.gif)

**Runs view** (`/runs`). Every run with its project, task and run number, state, current step, elapsed time and cost. The elapsed time ticks each second while a run is active.

![Runs view against the real factoryd](../../_memory/knowledgeBase/evidence/TASK-18/runs-real.png)

**Project filter.** The Project menu, or a URL of the form `/p/<project>` or `/runs?project=<project>`, limits every view to one project.

**Task page link.** Task cards link to `/p/<project>/t/<TASK-ID>`. That page is a stub saying it is not built yet; TASK-19 builds it.

## 3. Changes nobody asked for

1. **`/api/projects`** has a new `watcher` field: running, down or not-watched.
2. **`/api/events`** sends a new `project` message when a project's warnings, error or enabled flag change. This was needed so warnings update live.
3. **Projects removed from config.yml** are now marked disabled in the store. Before, a removed project stayed enabled forever and, with the new watcher field, showed a permanent "not watched" warning.
4. **The dev proxy** refuses requests that carry another site's Origin header (403). Otherwise any website could act through it once TASK-20 adds approve and abort.
5. **Static files** get cache headers: index.html is revalidated, hashed assets are cached.
6. **No new dependencies.**

## 4. Evidence per criterion

| # | Criterion | Result | How it was shown |
|---|---|---|---|
| AC1 | packages/web builds to static files served by factoryd | Shown | Real factoryd serves the board (screenshot above). Tests: static.test.ts covers fallback to index.html, content types, HEAD, `..` and symlink escapes, no token needed for static files, the Host check and the 404 when the app is not built. |
| AC2 | Board lists projects with warnings and their tasks with run state | Shown | Warnings screenshot and recording. Tests: projects-sync.test.ts (auto-commit set, cleared, cleared when disabled; removed projects disabled), manager.test.ts (watcher status), App.test.tsx (alerts). |
| AC3 | Runs view with current step, elapsed time and cost, updating live | Partly shown | Runs screenshot shows run 1: awaiting-human, implement, $0.29. Live updates were shown in the recording for task, project and stream recovery. Not shown live: run and step messages from a real run, because no run happened during the check. Unit tests cover them ("step messages" and the reducer tests in lib.test.ts). |
| AC4 | Verified in a browser with screenshots in notes | Shown | This section. Captured with Playwright's headless Chromium, because the Chrome DevTools connection timed out. |
| AC5 | Prominent warning naming the branch when main is off base | Shown | Warnings screenshot: 'Main checkout is on branch "feature-x", not base branch "main"'. |
| AC6 | Board is the landing page; runs waiting on the human highlighted | Shown | Board screenshot: TASK-38 run 1 in "Needs you" and an orange card. Agent questions are not a run state yet (see question 1). |
| AC7 | Every view spans all projects, can be filtered, labels each task with its project | Shown | Scratch board shows two projects together; every card and row carries a project badge. App.test.tsx covers filtered rendering. |
| DoD1 | Review systemArchitecture.md and repoStructure.md | Done | Updated: HTTP API, Web app, Project sync and Config entries; the web package layout. |
| DoD2 | Reconcile the design | Done | Section 9 now says the board lists every task (your decision, 2026-11-30). No other deviation. |
| DoD3 | Narrow tests, then the full run | Shown | Full run on main at 04a4f5b: core `Tests 164 passed, 2 skipped (166)`, daemon `Tests 74 passed (74)`, web `Tests 36 passed (36)`. Typecheck and build clean. |

Dev proxy, checked live: 200 before and after a factoryd restart, 403 for a foreign Origin, 200 for its own origin.

## 5. Deviations, judgment calls and open questions

1. **Agent questions in "Needs you"**: the engine has no run state for an agent question yet, so the strip shows awaiting-human and blocked only. TASK-33 should add its state to `NEEDS_HUMAN_STATES` in packages/web/src/lib/runs.ts.
2. **Config changes need a reload**: a change to a project's Backlog config (such as auto_commit) or its factory.yml shows only after a config.yml edit or a factoryd restart, because nothing watches those files. Fix now, or leave it as a known gap?
3. **Wording**: a disabled project says "No factory tasks", although the board lists every task. A small wording fix if you want it.
4. **Merged before review**: see "How to review". Revert main to a branch, or review it on main?

## 6. Independent review

An Opus reviewer read the merged diff (799b358 to fd8556d). It found no way to read files outside the web app folder, skip the Host and Origin checks, or reach the API without the token. It reported ten defects. A Sonnet agent fixed nine in 04a4f5b, and the fixes were re-checked live (recording above).

| Finding | What was done |
|---|---|
| Warnings and watcher status never refreshed live | New `project` live message; the board refetches projects on it |
| Live updates stopped for good after a factoryd restart | Banner asking for `factory open`; reconnect with backoff from 2 s to 30 s |
| An older fetch response could overwrite a newer live update | Responses older than the latest request are dropped; the first load waits for the stream to open |
| Step label could go back to an earlier step | Label taken only from the run's latest step |
| auto_commit warning left on a project that became invalid | Cleared when the project is disabled |
| Removed projects showed "not watched" forever | Marked disabled on sync |
| API error messages dropped | Message and code shown |
| Malformed URL blanked the page | Shows "not found" |
| Dev proxy kept a stale token; another site could act through it | Token re-read per request; foreign Origin refused |
| auto_commit change in a project's Backlog config not picked up | Not fixed; question 2 |

## 7. Diff summary

45 files, about 2,300 lines added, most of them in the web app and tests.

- **packages/web** (new views): `components/` holds the board, task card, Needs you strip, runs view, alerts and project filter. `lib/` holds the API client, router, live-update state, stream reconnect, run and warning rules, and formatting, with tests in `lib.test.ts`. `fixtures.ts` is used by tests only. `proxy.ts` is the dev proxy. `styles.css` is the one stylesheet.
- **packages/daemon**:
  - `http/static.ts`: serves the built app.
  - `server.ts`: routes non-API paths to the app.
  - `api-routes.ts`: adds the watcher field.
  - `events.ts`: adds the project message.
  - `evidence.ts`: shares the file-streaming code.
  - `projects-sync.ts`: auto_commit warning and disabling removed projects.
- **packages/core**:
  - `config/project.ts`: reads auto_commit.
  - `store.ts`: emits project changes.
  - `watcher/`: watcher status and the auto-commit warning kind.

## Response to review (2026-11-30, round 1)

Your answers: 1. reviewing on main is fine. 2. config reload stays a known gap, filed as TASK-41. 3. change "No factory tasks" to "No tasks".

Sent back: you expected a kanban view, and the board needs more sorting options. Questions on both are pending in chat before any code.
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
