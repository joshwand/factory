---
id: TASK-18
title: 'Web app: board and runs views'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-11-30T19:20:45Z'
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
- [x] #1 packages/web builds to static files served by factoryd
- [x] #2 Board view lists projects with warnings (invalid config, watcher down, auto_commit on) and their factory tasks with run state
- [x] #3 Runs view shows active and recent runs with current step, elapsed time and cost, updating live
- [x] #4 Verified in a browser with screenshots in notes
- [x] #5 The board shows a prominent warning naming the branch when a project's main checkout is not on its base branch (from getMainCheckoutStatus)
- [x] #6 The board is the landing page; runs waiting on the human (ready for review, an agent question, blocked) are highlighted
- [x] #7 Every view spans all configured projects by default, can be filtered to one, and labels each task with its project
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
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

## Round 3 (user, 2026-11-30)

Decisions: cards show a priority badge for high and medium; "needs you first" is not a sort option but applies under every sort (within each column, tasks whose open run waits on the human come first, then the chosen sort); column widths and Done expansion stay as they are. Sort options become Backlog order, Priority, Recently updated; an old `?sort=needs-you` URL falls back to the default.

Verification plan:
- Needs-you first under every sort: unit test per mode with a waiting task that would otherwise sort last; browser check that TASK-38 heads Done under Backlog order, Priority and Recently updated (screenshot of each).
- Sort menu has three options; `?sort=needs-you` gives Backlog order: unit test on parseSort; browser check.
- Priority badge: render test (high and medium shown, low and none not); screenshot with the Priority sort on the studio scratch project.
- No regressions: full build, test and typecheck on the branch; Done limit still keeps open runs.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
# Review: TASK-18 board and runs views

## Round 3: needs-you first under every sort, priority badges (ready for review)

### 1. How to review

- **Branch**: `task-18-kanban`, not merged.
- **Round 3 commits**:
  - 7746cc9: sort rule and badge.
  - 5e8fc20: architecture note.
- **See the round 3 code diff**: `git diff da6d798 7746cc9 -- packages`
- **See the whole branch**: `git diff main...task-18-kanban -- packages`
- **Try it**: the running factoryd at 127.0.0.1:4747 serves this branch build. Run `node packages/daemon/dist/cli.js open` from the repo.

### 2. What changed for you

- **"Needs you first" is no longer a sort.** Under every sort, tasks whose run waits on you (awaiting-human or blocked) lead their column. The rest follow the sort you chose. The Sort menu now has Backlog order, Priority and Recently updated. An old `?sort=needs-you` link shows Backlog order, though the old text stays in the address bar until you pick a sort.
- **Priority badges.** Cards show a red "high" or yellow "medium" badge. Low priority and no priority show nothing.

Priority sort: high tasks first in To Do, and TASK-38 still heads Done because its run waits on you.

![Priority sort with badges](../../_memory/knowledgeBase/evidence/TASK-18/round-3/priority-sort-with-badges.png)

Backlog order and Recently updated, with TASK-38 first in Done under both:

![Backlog order](../../_memory/knowledgeBase/evidence/TASK-18/round-3/backlog-order-needs-you-first.png)

![Recently updated](../../_memory/knowledgeBase/evidence/TASK-18/round-3/recently-updated-needs-you-first.png)

### 3. Changes nobody asked for

None. Other running tasks (not waiting on you) no longer get a place of their own in the order; they sort like any other task.

### 4. Evidence per round 3 decision

| Decision | Result | How it was shown |
|---|---|---|
| Waiting tasks first under every sort | Shown | Real board: TASK-38 first in Done under all three sorts (screenshots). Test: "puts runs waiting on the human first under every sort, then sorts the rest by the mode". |
| Three sort options; old link falls back | Shown | Browser: the menu lists Backlog order, Priority, Recently updated, and `/?sort=needs-you` showed Backlog order. Test: "parses known modes and falls back to backlog". |
| Priority badge for high and medium | Partly shown | Real board shows "high" badges (TASK-17, 18, 19, 39), and TASK-41 (low) has none. The real data has no medium task, so the medium badge is shown only by tests: "shows high and medium only" and "shows a priority badge for high and medium tasks only". |
| Collapsed Done still keeps open runs | Shown | Existing test "keeps a task with an open run in the collapsed done column even when it is the oldest" passes. |
| Full suite | Shown | On the branch at 7746cc9: core `Tests 164 passed, 2 skipped (166)`, daemon `Tests 76 passed (76)`, web `Tests 61 passed (61)`; typecheck and build clean. |

### 5. Open questions

None.

### 6. Independent review

An Opus reviewer read the round 3 diff and found no defects. It traced the comparator under all three sorts and confirmed that no references to the removed mode remain and that the collapsed Done column still keeps every open run. It also confirmed that the badge and the priority sort read priority the same way.

## Response to round 2 review (2026-11-30)

Your answers:

1. Add a priority badge. Done in round 3.
2. Column widths that differ between lanes are fine.
3. Done expansion resetting on reload is fine.
4. Changes required: needs-you first applies to every sort instead of being an option. Done in round 3.

## Round 2: kanban and sorting (reviewed; sorting changed in round 3)

### 1. How to review

- **Branch**: `task-18-kanban`, not merged. Main gets it only after you approve.
- **Commits**:
  - 8e30368: API adds each project's statuses.
  - 165ef77: kanban (merged into the branch as 1b5fa02).
  - 67d67e0: Board link keeps the sort.
  - 5673423: full width, task dates, open runs kept in Done.
  - 0394354: notes.
  - da6d798: disabled and unknown-status projects.
- **See the code diff**: `git diff main...task-18-kanban -- packages`
- **Try it**: the running factoryd at 127.0.0.1:4747 now runs the branch build, from the worktree `.claude/worktrees/task-18-kanban`. Run `node packages/daemon/dist/cli.js open` from the repo.

### 2. What changed for you

**The board is a kanban.** Each project gets its own lane. Its columns are the project's own Backlog statuses in their configured order, so this repo shows "Up Next" and a Studio-style project shows "Next Up". A task whose status is not in the list goes to an "Other status" column at the end. The "Needs you" strip stays on top, and the board uses the full window width.

![Board sorted by Needs you first: TASK-38 heads the Done column](../../_memory/knowledgeBase/evidence/TASK-18/round-2/board-needs-you-sort.png)

![A project with different status names and a task in an unlisted status](../../_memory/knowledgeBase/evidence/TASK-18/round-2/studio-lane-own-statuses.png)

**Sorting.** A Sort menu above the lanes sorts the cards within each column:

- **Backlog order** (default): Backlog's own manual order.
- **Priority**: high, medium, low, then none.
- **Recently updated**: the task's own Backlog update date.
- **Needs you first**: tasks whose run waits on you, then other tasks with a run, then the rest.

Task number breaks ties. The sort is kept in the URL (`?sort=priority`), survives a reload, is kept when you change the project filter, and is kept by the Board link when you come back from Runs.

**Done column.** It shows the 10 most recently updated tasks, plus any task with an open run, so a run waiting on you is never hidden. "Show all N" expands it and "Show fewer" collapses it again. Left image: collapsed (TASK-38 kept although it is older). Right: expanded.

![Done column collapsed and expanded](../../_memory/knowledgeBase/evidence/TASK-18/round-2/done-collapsed-and-expanded.png)

**Live updates move cards.** Changing a task's status in a terminal moves its card to the new column without a reload:

![Cards moving between columns live](../../_memory/knowledgeBase/evidence/TASK-18/round-2/kanban-live.gif)

Full recording: [kanban-live.mp4](../../_memory/knowledgeBase/evidence/TASK-18/round-2/kanban-live.mp4).

**Disabled project.** It shows its error and "No tasks" (previously "No factory tasks").

![Disabled project](../../_memory/knowledgeBase/evidence/TASK-18/round-2/disabled-project.png)

**Narrow window.** Columns scroll sideways inside the lane; the page itself does not scroll sideways.

![Narrow window](../../_memory/knowledgeBase/evidence/TASK-18/round-2/narrow-window.png)

### 3. Changes nobody asked for

1. `/api/projects` gains `statuses` and `doneStatus` for each project. The board needs them for its columns.
2. If factoryd has no status list for an enabled project (for example the global config failed to load at startup), the lane builds its columns from the tasks' own statuses. A note says the order is unknown.
3. The task card no longer shows its status, since the column says it. It still shows the status in the "Other status" column.

### 4. Evidence per round 2 decision

| Decision or plan item | Result | How it was shown |
|---|---|---|
| Lane per project, columns from its own statuses | Shown | Screenshots above (factory and studio lanes). Tests: "makes one column per status in each project's own order, even when status names differ"; "stacks a lane per project with columns named by that project's statuses". |
| Unknown status column | Shown | Studio screenshot ("Blocked upstream" was set by editing the scratch task file, since the CLI refuses unknown statuses). Test: "puts tasks with a status outside the list in one extra column at the end". |
| Kanban replaces the grid | Shown | Screenshots. |
| Sort options in the URL | Shown | Checked in the browser: each mode reorders the columns, for example Recently updated puts TASK-41 first in To Do and Needs you first puts TASK-38 first in Done; the Board link returned to `/?sort=priority`. Tests: one per mode under "sortTasks", the "sort in the URL" tests, "sorts by Backlog's own updatedAt date before the snapshot time". |
| Done shows 10 recent with Show all N | Shown | Side-by-side screenshot; "Show all 17" then "Show fewer" clicked in the browser. Tests: "done column limit" tests, including "keeps a task with an open run in the collapsed done column even when it is the oldest". |
| "No tasks" wording | Shown | Disabled-project screenshot. Tests: "says No tasks for an empty or disabled project", "hides the stored tasks of a disabled project". |
| Live updates, Needs you, warnings, filter still work | Shown | Recording; all earlier tests pass. |
| Edge cases: empty project, narrow window, many columns | Shown | Narrow-window screenshot (lane 1380 px wide inside 618 px, page does not overflow); "No tasks" test. |
| Full suite | Shown | On the branch at da6d798: core `Tests 164 passed, 2 skipped (166)`, daemon `Tests 76 passed (76)`, web `Tests 59 passed (59)`; typecheck and build clean. |

Browser checks ran against a separate factoryd using a copy of the real factory state and a scratch Studio-style project, captured with Playwright's headless Chromium.

### 5. Judgment calls and open questions

1. **Priority on cards**: cards do not show their priority, so the Priority sort is hard to see working. Add a small priority badge (high and medium only)?
2. **Column widths**: lanes with more columns get narrower columns, so the columns of two projects do not line up. Fine as is?
3. **Expanded Done**: whether Done is expanded is not kept in the URL; it resets on reload.
4. **Config changes**: changing a project's statuses or done status shows on the board only after a config.yml edit or a factoryd restart. This is part of TASK-41, and I added the two related review findings there.

### 6. Independent review

An Opus reviewer read the round 2 diff. It found the sorting, the Done limit, the URL handling and the live updates correct.

| Finding | What was done |
|---|---|
| A disabled project showed its stored tasks under "Other status" | Shows "No tasks"; test and screenshot |
| Every project showed only "Other status" if the global config failed to load at startup | Columns come from the tasks' statuses, with a note; test |
| A done-status-only config change does not reach an open board | Not fixed; added to TASK-41 |
| Overlapping config reloads can leave an older status list | Not fixed; added to TASK-41 (the watchers share this race) |

Found in my own browser check and fixed before the review: the board sat in a narrow centered column, which hid Done on wide screens; "Recently updated" used factory's snapshot time instead of the task's date; the collapsed Done column could hide TASK-38.

### 7. Diff summary

16 files, about 640 lines added, more than half of them tests.

- **packages/web**:
  - `lib/kanban.ts`: columns, sorts, Done limit, sort in the URL.
  - `components/Board.tsx`: lanes, columns and the sort menu.
  - `TaskCard.tsx`: no status except in the Other column.
  - `App.tsx`: full width, Board link keeps the sort.
  - `route.ts`: `?sort=`.
  - `styles.css`: lanes and columns.
- **packages/daemon**:
  - `projects-sync.ts`: keeps each project's statuses and done status from the last sync.
  - `api-routes.ts`, `server.ts`, `factoryd.ts`: serve them.

## Response to round 1 review (2026-11-30)

Your answers:

1. Reviewing round 1 on main is fine.
2. The config reload gap stays open, filed as TASK-41.
3. "No factory tasks" becomes "No tasks". Done in round 2.

You also asked for a kanban and more sorting options, and chose a lane per project, the kanban replacing the grid, all four sorts, and Done showing the 10 most recent. That is round 2 above.

## Round 1: board, runs view and live updates (reviewed, on main)

Merges b7ce601, fd8556d, 04a4f5b; diff `git diff 799b358 04a4f5b -- packages`.

- **Served by factoryd**: `factory open` opens the web app.
- **Runs view**: lists runs with state, step, elapsed time and cost.
- **Project warnings**: invalid config, watcher down with the reason, not watched, auto_commit on, main checkout off base. They update live.
- **Recovery after a restart**: after a factoryd restart the page asks for `factory open` and then reconnects.
- **Dev proxy**: `pnpm --filter @factory/web dev` proxies the API.

![Warnings](../../_memory/knowledgeBase/evidence/TASK-18/board-warnings-and-live-hold.png)

![Live updates in round 1](../../_memory/knowledgeBase/evidence/TASK-18/live-updates.gif)

![Runs view](../../_memory/knowledgeBase/evidence/TASK-18/runs-real.png)

Round 1 criteria evidence:

| # | Result | Evidence |
|---|---|---|
| AC1 | Shown | Served live; static.test.ts. |
| AC2 | Shown | Warnings screenshot and recording; projects-sync, manager and alert tests. |
| AC3 | Partly shown | Runs screenshot; run and step live messages covered by unit tests only, since no run happened during the check. |
| AC4 | Shown | Screenshots and recordings in this section. |
| AC5 | Shown | 'Main checkout is on branch "feature-x"' in the warnings screenshot. |
| AC6 | Shown | TASK-38 in "Needs you" and highlighted. |
| AC7 | Shown | Two projects together, filter, project badges. |
| DoD1 | Done | systemArchitecture.md and repoStructure.md updated in both rounds. |
| DoD2 | Done | Design section 9: the board lists every task. |
| DoD3 | Shown | Round 1 on main: core 164 passed and 2 skipped, daemon 74, web 36. Round 2 figures are above. |

Round 1's independent review: an Opus reviewer found ten defects, nine fixed in 04a4f5b (live project warnings, stream recovery after restart, out-of-order fetches, step label, error messages, malformed URLs, dev proxy token and Origin, stale and removed-project warnings). The tenth, the per-project config reload, is TASK-41. Agent questions are not a run state yet, so TASK-33 must add its state to `NEEDS_HUMAN_STATES` in packages/web/src/lib/runs.ts.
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

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Approved by the user after three review rounds (2026-11-30) and merged to main: round 1 in b7ce601, fd8556d and 04a4f5b; rounds 2 and 3 in e9bf4af.

factoryd serves the web app. The board is the landing page: a kanban with one lane per project and columns from that project's own Backlog statuses, plus "Other status" for unlisted ones. Within each column, runs waiting on the human come first, then Backlog order, priority or recently updated (kept in the URL). Cards show high and medium priority badges, holds and open runs. Done shows the 10 most recent tasks plus every open run, with "Show all N". A "Needs you" strip and live project warnings (invalid config, watcher down, auto_commit on, main checkout off base) sit on top. The runs view lists runs with step, elapsed time and cost. Live updates come over server-sent events and recover after a factoryd restart once the user runs factory open. A Vite dev proxy is included.

Tests on main: core 164 passed and 2 skipped, daemon 76, web 61. Evidence (screenshots and recordings) is in the review section above.

Known gaps:
- TASK-41: project config reloads.
- AC3: run and step live messages are covered by unit tests only, because no run happened during the browser checks.
- TASK-33 must add its agent-question state to NEEDS_HUMAN_STATES.
<!-- SECTION:FINAL_SUMMARY:END -->
