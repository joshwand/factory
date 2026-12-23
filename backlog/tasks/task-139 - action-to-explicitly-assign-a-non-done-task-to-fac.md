---
id: TASK-139
title: action to explicitly assign a non-done task to factory
status: Done
assignee:
  - '@factory'
created_date: '2026-12-22T22:01:00Z'
updated_date: '2026-12-23T05:30:19Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
according to the critera in factory.yaml.

button on card in board view (visible only on hover) and in task view (if not done and not assigned already).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A board card for a non-done, unassigned task with no open run shows an 'Assign to factory' button only while hovered or focused, and no card for a done, already-assigned or open-run task shows it
- [x] #2 The task page header shows the 'Assign to factory' button for a task that is not done, not assigned to factory and has no open run, and does not show it otherwise
- [x] #3 Clicking the button adds the project's trigger assignee from factory.yml to the task's assignees (keeping others) and sets the task to the ready status, so the watcher queues a run
- [x] #4 The server takes the assignee and ready status from the project's factory.yml, and the new POST route refuses a done task, an already assigned task, a task with an open run (409), an unknown task (404) and a malformed id (400) without changing the task
- [x] #5 When the main checkout is off its base branch the change is held and the UI says it is queued instead of reporting success; a failed request shows its error and leaves the button usable
- [x] #6 After a successful click the button disappears and the @factory chip shows on the card and on the task page without a manual reload
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 114 verification plan

### Implementation plan

Findings: the only trigger rule is in factory.yml (assignee "@factory", status ready = "Up Next"); core/watcher/trigger.ts isTriggerable/decideTrigger starts a run when a task newly becomes ready plus assigned. The web app hard-codes FACTORY_ASSIGNEE in lib/assignee.ts, so the server must apply the project's real rule. BacklogAdapter already has setAssignees (replaces all) and setStatus, with a held-write queue when main is off base. TaskCard is rendered only in Board.tsx; the task header is Header in TaskPage.tsx. No existing HTTP route writes task fields (all POSTs are run actions), so a task-level POST route is new. There are no manual-move or CLI entry points involved; a hand edit in Backlog already works through the watcher and is unchanged.

Steps, in order:
1. core: add `assignToFactory`-style logic as a small pure helper next to trigger.ts (for example `planAssignment(rule, task, hasOpenRun)` returning `{ assignees, status | undefined }` or a refusal code: not-found, done, already-assigned, open-run). Unit test it. Export from @factory/core index.
2. daemon engine-host.ts: have createEngine also return `backlogFor(project)` (the existing per-checkout adapter map), so the new route shares the write queue and mutex with the engine.
3. daemon api-routes.ts: add `assignToFactory?: (project: Project, taskId: string) => Promise<{ held: boolean; branch?: string }>` to ApiDeps and route `POST /api/projects/:slug/tasks/:taskId/assign-factory` (503 when dep missing, as for run actions). The handler validates slug and taskId, reads the snapshot (404 if none), checks for an open run via store.listOpenRuns, then calls the dep. Error codes map to 404/409 through a status table like APPROVE_STATUS. Success returns `{ taskId, assignees, status, held }`. The dep implementation (in factoryd.ts, or a new assign.ts): loadProject for config, triggerRuleFor, adapter.setAssignees(existing + trigger assignee) then adapter.setStatus(readyStatus) only if different (assignee first, so the task becomes triggerable in one step); report held if either write is held.
4. daemon factoryd.ts: wire the dep into startHttpServer; check server.ts passes ApiDeps through.
5. web lib/api.ts: add `postAssignToFactory(project, taskId, fetcher)` returning the response and throwing ApiError like postRunAction.
6. web: new component `AssignToFactoryAction.tsx` with props `{ project, taskId, task status, assignees, doneStatus, hasOpenRun, post?, onDone? }`, a pure `canAssignToFactory(...)` helper in lib/assignee.ts (not done, not isAssignedToFactory, no open run), button label constant "Assign to factory", working state (reuse WORKING_LABEL), error text via actionErrorMessage, status line on success or held. ProjectInfo.doneStatus already reaches the web; pass it to TaskCard from Board.tsx. On task page, doneStatus comes from the project list in DataState (check where state.projects lives) or from the project's statuses.
7. TaskCard.tsx: render the action inside .card-head or a footer; styles.css: hide it by default and show on `.card:hover` and `.card:focus-within` (keyboard reachable; do not use display:none so focus works, use opacity or visibility rule that :focus-within overrides). On touch devices without hover, keep it reachable via focus-within.
8. TaskPage.tsx Header: render the action when `task` is loaded and the rules pass; reload the task after success (the useLoaded reload) so the chip and button update. Board: confirm how snapshots refresh (SSE or poll); if the board does not refetch tasks on its own after the watcher updates, trigger a refetch in onDone.
9. Tests (vitest, existing patterns in approve-routes.test.ts, BlockedActions.test.tsx, assignee.test.ts, FactoryChip.test.tsx): core helper; route (success with fake adapter, done 409, already assigned 409, open run 409, unknown task 404, bad id 400, no dep 503, held result); web canAssignToFactory table, component click success/error/working state, card visibility rules, header placement.
10. Update the verify-factory features/board.md and task-page.md Gotchas with the new handle (button named "Assign to factory").

### Verification plan

### Approach
Automated tests cover the rules and error cases; a scratch instance (verify-factory skill: launch.sh, doctor.sh, drive.py snap/api, cleanup.sh; headless Playwright only) shows the real board and task page. The scratch project has TASK-1 to TASK-6 in each column, none assigned to @factory. Plan approval is not needed: the check stops once the run exists at awaiting-plan (agent spend, if any, up to about $0.20 for the plan step; I will abort the run or clean up right after). Expected total spend under $0.50, inside the $2 allowance.

### Per criterion
1. (new) Board hover: tests assert the button is in the card markup only when allowed and the CSS rule shows it on hover/focus-within; observed with Playwright: screenshot of a card unhovered (no button) and hovered (button), cropped to the card, plus the -full.png.
2. (new) Task page: observed on /p/vf-demo/t/TASK-2 (To Do, unassigned): button in the header; absent on a done task (TASK-5 or the Done column task) and on an assigned one.
3. (new) Click effect: observed. Click on the board; then read `backlog/tasks/*.md` for assignee @factory and status Up Next, `GET /api/projects/vf-demo/tasks` snapshot, and the run appearing (store runs row via sqlite3 -readonly). Test asserts the adapter calls (assignees merged, then status).
4. (new) Rule from factory.yml: test with a config whose trigger assignee and status differ from the defaults; read check of the diff that the web never sends the assignee.
5. (new) Refusals: route tests for done, already assigned, open run, unknown task, bad id; observed with `drive.py api --method POST` on a done task and an assigned task returning 409.
6. (new) Held write: test with an adapter whose main checkout is off base returns held and the UI text says queued.
7. (new) After success the button disappears and the @factory chip appears without a manual reload.

### Edge cases
Task with other assignees keeps them; a task already in Up Next but unassigned only gets the assignee; In Progress or Pending Review task with no open run; double click (second click ignored while working); server error shown in the card; keyboard focus shows the button.

### Regression checks
Existing board journey (`drive.py journey board`) and task-page journey; run cards (Approve, Blocked actions, Resolve conflicts) still render; Needs-you strip unchanged; `pnpm -r test`, typecheck and lint pass.

### Scenarios

1. Assign from board card on hover
   - One-line spec: Hovering a non-done, unassigned card shows the button; clicking it assigns the task to factory and moves it to Up Next.
   - Steps:
     1. Open /p/vf-demo and screenshot TASK-2's card without hover: no Assign to factory button.
     2. Hover TASK-2's card: the button Assign to factory is visible; screenshot cropped to the card.
     3. Click the button: it shows a working state, then the card shows the @factory chip and the button is gone.
     4. The card appears in the Up Next column and a run (awaiting plan or queued) shows on it.
     5. Read the task file: assignee @factory, status Up Next; other assignees, if any, are kept.
2. Assign from task page
   - One-line spec: The task page header offers the button for an eligible task and updates in place after the click.
   - Steps:
     1. Open /p/vf-demo/t/TASK-1 (unassigned, not done): the button is in the header.
     2. Click it: the status chip changes to Up Next and the @factory chip appears without a manual reload.
     3. The button is gone after the click and the Run section shows the new run.
3. Not offered when not eligible
   - One-line spec: The button is absent for done, already-assigned and open-run tasks on both views.
   - Steps:
     1. On the board, hover a card in Done: no button.
     2. Hover a card already showing the @factory chip: no button.
     3. Hover a card with an open run: no button.
     4. On the task page of a done task: no button; of an assigned task: no button.
4. Server refuses a stale request
   - One-line spec: A direct POST for an ineligible task is rejected with a clear code and changes nothing.
   - Steps:
     1. POST assign-factory for a done task: 409 with an error code, task file unchanged.
     2. POST for an already assigned task: 409.
     3. POST for a task with an open run: 409.
     4. POST for a missing task id: 404; for a malformed id: 400.
     5. POST without the token: 401.
5. Main checkout off its base branch
   - One-line spec: The writes are held and the UI says so rather than claiming success.
   - Steps:
     1. Check out another branch in the scratch project's main checkout.
     2. Click Assign to factory on an eligible card.
     3. The UI shows a message that the change is queued until main is back on main, and the task file is unchanged.
     4. Return main to its base branch: the held writes apply and the task becomes assigned.
6. Keyboard access
   - One-line spec: The hover-only button is reachable by keyboard.
   - Steps:
     1. Tab to a card's link and then onward: the button becomes visible when focus is inside the card.
     2. Press Enter on it: the task is assigned.

### Expected methods

- AC 1: observed
- AC 2: observed
- AC 3: observed
- AC 4: test
- AC 5: test
- AC 6: test

<!-- factory:end run 114 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session ea992bb9-c6e3-49a3-9f50-9f2b37e32dc8:
Changed: Added the Assign to factory action. Core: planAssignment in packages/core/src/watcher/assign.ts (refuses done, already-assigned and open-run tasks; otherwise adds the trigger assignee, keeping others, and moves the task to ready). Daemon: new POST /api/projects/:slug/tasks/:taskId/assign-factory route (409 for done, already assigned and open run; 404 unknown task or project; 400 malformed id; 503 when the dependency is not wired), plus createAssignToFactory in assign.ts which reads the assignee and ready status from the project's factory.yml and writes through the engine's shared per-checkout adapter (createEngine now also returns adapterFor). Web: AssignToFactoryAction component, canAssignToFactory helper, postAssignToFactory in api.ts (postRunAction now shares a postJson helper), hover/focus-only button on board cards (opacity rule in styles.css; always visible on touch devices), always-visible button in the task page header, working/error/queued-until-main-is-back states, and immediate local update of the chip plus a task refetch after success. Updated the verify-factory board.md and task-page.md gotchas. Committed in two commits on the branch.
Verified: pnpm -r typecheck exits 0 and pnpm -r test exits 0 (web 449 tests, core 1435 passed with 4 skipped, daemon 334), both saved through save_check. New tests: core planAssignment; daemon createAssignToFactory (factory.yml with non-default trigger assignee, status and base branch, assignee-then-status write order, held result, refusals without writes, unloadable config) and route tests (success, open-run flag, held, 409 for each refusal code, 404, 400, 401, 503); web canAssignToFactory table, component click/working/double-click/held/error-retry, card and header visibility rules, and a CSS hover/focus-within rule check. Not verified: lint (no package defines a lint script) and the live scratch-instance run (hover and keyboard screenshots, real click effect on the task file and run, main-off-base held case, curl refusals), which the instructions left to the verify step.
Left: Live verification on a scratch factoryd with headless Playwright: board hover screenshots, click effect on the task file, /api snapshot and run row, task-page click, ineligible cards and pages, direct POST refusals, main off base branch held case, and keyboard access (acceptance criteria 1, 2, 3 and 6 as 'observed'). Unconfirmed live: that held writes apply once main returns to its base branch (relies on the existing adapter write queue), and the task-page reload after assigning.
Evidence: typecheck.log: output of pnpm -r typecheck for all packages, with exit code 0
tests.log: output of the build followed by pnpm -r test (web 449, core 1435 passed with 4 skipped, daemon 334), with exit code 0

Review of run 114 by opus: blocks merging
The feature works, but the held-write message names the wrong branch. When main is off its base branch, the UI reads "Queued until main is back on <the current branch>", because the server passes on the adapter's current-branch value, and the daemon test fakes that value, so it cannot catch this. On the task page, the header keeps showing the status from the click response for as long as the page is open, so it shows "Up Next" while the run moves the task on. Smaller gaps: the web hardcodes @factory, a failure between the two writes leaves the task half-assigned, and lint and the board journey were never run.

Fix round 2 (review), session ea992bb9-c6e3-49a3-9f50-9f2b37e32dc8:
Changed: Daemon: a held assign now reports the project base branch (not the branch main is on). A failed status write after the assignee write throws a distinct 500 error "assigned-not-ready" whose message says to move the task by hand; the web shows that message. The project list now carries triggerAssignee from factory.yml, and the web uses it for button eligibility and the chip (default @factory when absent). The card and the task header use the assign response only while the task's updatedAt is unchanged since the click, so they follow the reloaded task afterwards. Tests added or updated for each.
Verified: pnpm -r typecheck exits 0. pnpm -r test exits 0 (web 451 tests; daemon and core pass). My first test run failed one daemon test (projects-sync expected the old status shape); I updated it and the rerun passed. New tests: held result reports "trunk" when the adapter says "other"; status-write failure gives assigned-not-ready after only the assignee write; the header shows the reloaded status "In Progress" after an accepted assign and drops the chip when the assignee is later removed; a project with trigger assignee @bot hides the button and shows the chip for @bot tasks. Not run: lint (no lint script exists) and the live journeys (left to verify).
Left: The live scratch-instance check: the board and task-page journeys, merging an existing assignee in the real app, an open-run 409 over HTTP, and the held case showing the base branch. The assigned-but-not-ready failure has no automatic recovery; the user must move the task by hand.
Evidence: typecheck.log: pnpm -r typecheck for all packages, exit 0
tests.log: build then pnpm -r test for web, core and daemon, exit 0
Verdicts:
- s71: addressed, createAssignToFactory returns loaded.config.baseBranch when held. The daemon test now fakes a held branch of 'other' and expects 'trunk'.
- s72: addressed, Header uses the response only while the task's updatedAt equals the one at click time; otherwise it shows the reloaded task. Test rerenders with In Progress and expects it.
- s73: addressed, A setStatus failure throws the distinct code assigned-not-ready (500) with a message to move the task by hand; the UI shows it. Test covers it. I chose the distinct error over a retry path to keep the already-assigned refusal rule.
- s74: addressed, ProjectInfo.triggerAssignee comes from factory.yml via the status registry and /api/projects. canAssignToFactory and the chip use it in the card and header. Test uses @bot.
- s75: addressed, The card clears its override once the task's updatedAt differs from the one at click time. A later removal of the assignee then shows through; the test covers this on the header, which uses the same logic.

Review of run 114 by opus: nothing blocks merging
The round-1 fixes are in place and tested: the queued message names the base branch, the header and card overrides follow the reloaded task, a failed status write gets a distinct error, and the trigger assignee comes from factory.yml. One yellow issue remains: the queued text says the task "is assigned then", but held writes apply only when factory's next write arrives. There are also minor issues: the queued text stays up and hides the button, the hidden card button leaves an empty gap, and the open-run 409 and other-assignee merge are still covered only by tests.

Evidence for run 114: 8 pass, 2 fail
Failing: check 2, check 4
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-139?run=114

Fix round 3 (human comment), session ea992bb9-c6e3-49a3-9f50-9f2b37e32dc8:
Changed: Held Backlog writes now replay by themselves when main returns to its base branch: ProjectWatcher has a new onMainBackOnBase hook, called once when its base check sees main go from off base to on base (from any of its checks, not just the timer), and factoryd wires it to the project's shared adapter flushHeld(). The queued text is unchanged and is now true. The Assign button on a board card is overlaid top-right (absolute, opacity 0 until hover/focus) so it takes no height. The "Queued" status line is dropped when the task's updatedAt changes, which brings the button back if the write never applied (taskVersion prop on the action).
Verified: pnpm -r typecheck exit 0 and pnpm -r build plus pnpm -r test exit 0 (web 452, core 1437 passed with 4 skipped, daemon 336). My first typecheck run failed because it ran before core was rebuilt; it passed after the build. New tests: the hook fires once on return to base and not while on base or off it; a throwing hook goes to onError without stopping the watcher; the CSS overlay rule is present; the queued line disappears and the button returns when taskVersion changes. The factoryd wiring to flushHeld() has no test of its own, and the real flush with a real adapter and branch switch was not run here. Lint was not run: no package defines a lint script.
Left: Live check by verify: hold a write with main off base, return main, and see the task become assigned without another write (s144); look at an unhovered card screenshot for the gap (s126); run the board and task-page journeys (s76). Lint cannot be run because the repo has no lint script (s143).
Evidence: typecheck.log: pnpm -r typecheck, exit 0
tests.log: build then pnpm -r test for web, core and daemon, exit 0
Verdicts:
- s124: addressed, Chose the real fix: the watcher calls onMainBackOnBase when main returns to base and factoryd calls adapter.flushHeld(), so the 'assigned then' text is now accurate. Core tests cover the hook; the factoryd wiring itself is untested.
- s125: addressed, The status line is tied to the task's updatedAt at click time and is dropped when it changes, so the button returns. Test added.
- s126: addressed, Card button is position:absolute at the top-right with opacity 0, so it adds no height; CSS test checks the rule. I did not view a screenshot.

Review of run 114 by opus: nothing blocks merging
The round 3 fix works: the watcher now spots main returning to its base branch and factoryd replays held Backlog writes, so the queued message tells the truth. Two watcher tests and a live check cover it. One minor issue remains: factoryd does not log a failed replay.

Evidence for run 114: 10 pass, 0 fail
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-139?run=114

Fix round 4 (human comment), session ea992bb9-c6e3-49a3-9f50-9f2b37e32dc8:
Changed: factoryd's handler for main returning to its base branch now uses a new replayHeldWrites function (packages/daemon/src/held-writes.ts). When flushHeld() returns an error it logs at error level with the path, how many writes were flushed, how many remain and the reason. A successful flush still logs at info, and nothing is logged when no writes were held.
Verified: pnpm -r typecheck exits 0. pnpm -r test exits 0; the daemon package ran 345 tests. The new held-writes.test.ts covers the failed replay (error log with the expected fields), a successful flush (info) and an empty queue (no log). I did not run a real failing replay in a live factoryd.
Left: Live checks stay with verify: the other-assignee merge in the real app (s206) and the open-run 409 over HTTP (s207, s76). The repo has no lint script, so lint cannot be run.
Evidence: typecheck.log: pnpm -r typecheck, exit 0
tests.log: pnpm -r test for web, core and daemon, exit 0, including the new held-writes tests
Verdicts:
- s197: addressed, A flushHeld() error is now logged with log.error including path, flushed, remaining and the reason; unit test added.

Review of run 114 by opus: nothing blocks merging
I found no new problems this round. The failed-replay logging (s197) is fixed and tested. Verify's live evidence closes the earlier verification gaps (s76), and the held-write choice from round 2 no longer applies because main returning to its base branch now replays held writes automatically.

Evidence for run 114: 9 pass, 0 fail
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-139?run=114
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-22T22:03:07Z

---

executor: factory
run: 114
plan: waiting for approval

---

author: factory
created: 2026-12-22T22:09:57Z

---

executor: factory
run: 114
plan: approved by web
acceptance criteria proposed to add:
- A board card for a non-done, unassigned task with no open run shows an 'Assign to factory' button only while hovered or focused, and no card for a done, already-assigned or open-run task shows it
- The task page header shows the 'Assign to factory' button for a task that is not done, not assigned to factory and has no open run, and does not show it otherwise
- Clicking the button adds the project's trigger assignee from factory.yml to the task's assignees (keeping others) and sets the task to the ready status, so the watcher queues a run
- The server takes the assignee and ready status from the project's factory.yml, and the new POST route refuses a done task, an already assigned task, a task with an open run (409), an unknown task (404) and a malformed id (400) without changing the task
- When the main checkout is off its base branch the change is held and the UI says it is queued instead of reporting success; a failed request shows its error and leaves the button usable
- After a successful click the button disappears and the @factory chip shows on the card and on the task page without a manual reload

---

author: factory
created: 2026-12-22T22:10:09Z

---

executor: factory 5479c7c-dirty
run: 114
starting: implement

---

author: factory
created: 2026-12-23T02:55:42Z

---

executor: factory
run: 114
sent back by: web
fix round: 3
comment: The queued message promises the task 'is assigned then', but held writes apply only when another write arrives, not when main returns to its base branch s124 · AC5 held write and queued message

Expected: The queued text matches what happens. Either the held assignment applies once main is back on its base branch, or the text says it applies with factory's next write after that.
Actual: BacklogAdapter replays the queue only inside its next write (core/src/backlog/adapter.ts:254). Nothing calls flushHeld() when the branch changes back. Verify saw TASK-3 stay unassigned after main returned to main, until the next assignment flushed it. The UI text 'Queued until main is back on main; the task is assigned then.' tells the user the assignment will happen by itself.
Proposed fix: call adapter.flushHeld() when the watcher sees main back on its base branch. Add test(s) for it as well

---

author: factory
created: 2026-12-23T03:53:12Z

---

executor: factory
run: 114
sent back by: web
fix round: 4
comment: 🟢 factoryd's onMainBackOnBase handler drops a failed replay without logging it s197 · AC5 held write and queued message

Expected: If replaying held writes fails when main returns to its base branch, factoryd logs the failure so the user can find out why the queued assignment never happened.
Actual: packages/daemon/src/factoryd.ts logs only when flush.flushed > 0. flushHeld() returns FlushResult.error when a replay fails (core/src/backlog/queue.ts:76) and does not throw, so the watcher's onError catch never sees it. A failed replay stays queued until the next Backlog write, and no log line explains why.
Comments: This is minor. The success path was observed live (factoryd.log 'applied Backlog writes held ... flushed:2'). Verify reported pass for AC 5; review found a problem here.
Proposed fix: In the onMainBackOnBase handler, call log.error (or log.warn) when flush.error is set, including the path and the remaining count.

---

author: factory
created: 2026-12-23T05:30:12Z

---

executor: factory
run: 114
merged: 56cb17790ec52993265b28beec717661b063b3ad
branch: main
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 114 (branch factory/TASK-139-r1) into main as commit 56cb17790ec52993265b28beec717661b063b3ad.

Round 1:
Changed: Added the Assign to factory action. Core: planAssignment in packages/core/src/watcher/assign.ts (refuses done, already-assigned and open-run tasks; otherwise adds the trigger assignee, keeping others, and moves the task to ready). Daemon: new POST /api/projects/:slug/tasks/:taskId/assign-factory route (409 for done, already assigned and open run; 404 unknown task or project; 400 malformed id; 503 when the dependency is not wired), plus createAssignToFactory in assign.ts which reads the assignee and ready status from the project's factory.yml and writes through the engine's shared per-checkout adapter (createEngine now also returns adapterFor). Web: AssignToFactoryAction component, canAssignToFactory helper, postAssignToFactory in api.ts (postRunAction now shares a postJson helper), hover/focus-only button on board cards (opacity rule in styles.css; always visible on touch devices), always-visible button in the task page header, working/error/queued-until-main-is-back states, and immediate local update of the chip plus a task refetch after success. Updated the verify-factory board.md and task-page.md gotchas. Committed in two commits on the branch.
Verified: pnpm -r typecheck exits 0 and pnpm -r test exits 0 (web 449 tests, core 1435 passed with 4 skipped, daemon 334), both saved through save_check. New tests: core planAssignment; daemon createAssignToFactory (factory.yml with non-default trigger assignee, status and base branch, assignee-then-status write order, held result, refusals without writes, unloadable config) and route tests (success, open-run flag, held, 409 for each refusal code, 404, 400, 401, 503); web canAssignToFactory table, component click/working/double-click/held/error-retry, card and header visibility rules, and a CSS hover/focus-within rule check. Not verified: lint (no package defines a lint script) and the live scratch-instance run (hover and keyboard screenshots, real click effect on the task file and run, main-off-base held case, curl refusals), which the instructions left to the verify step.
Left: Live verification on a scratch factoryd with headless Playwright: board hover screenshots, click effect on the task file, /api snapshot and run row, task-page click, ineligible cards and pages, direct POST refusals, main off base branch held case, and keyboard access (acceptance criteria 1, 2, 3 and 6 as 'observed'). Unconfirmed live: that held writes apply once main returns to its base branch (relies on the existing adapter write queue), and the task-page reload after assigning.

Round 2:
Changed: Daemon: a held assign now reports the project base branch (not the branch main is on). A failed status write after the assignee write throws a distinct 500 error "assigned-not-ready" whose message says to move the task by hand; the web shows that message. The project list now carries triggerAssignee from factory.yml, and the web uses it for button eligibility and the chip (default @factory when absent). The card and the task header use the assign response only while the task's updatedAt is unchanged since the click, so they follow the reloaded task afterwards. Tests added or updated for each.
Verified: pnpm -r typecheck exits 0. pnpm -r test exits 0 (web 451 tests; daemon and core pass). My first test run failed one daemon test (projects-sync expected the old status shape); I updated it and the rerun passed. New tests: held result reports "trunk" when the adapter says "other"; status-write failure gives assigned-not-ready after only the assignee write; the header shows the reloaded status "In Progress" after an accepted assign and drops the chip when the assignee is later removed; a project with trigger assignee @bot hides the button and shows the chip for @bot tasks. Not run: lint (no lint script exists) and the live journeys (left to verify).
Left: The live scratch-instance check: the board and task-page journeys, merging an existing assignee in the real app, an open-run 409 over HTTP, and the held case showing the base branch. The assigned-but-not-ready failure has no automatic recovery; the user must move the task by hand.

Round 3:
Changed: Held Backlog writes now replay by themselves when main returns to its base branch: ProjectWatcher has a new onMainBackOnBase hook, called once when its base check sees main go from off base to on base (from any of its checks, not just the timer), and factoryd wires it to the project's shared adapter flushHeld(). The queued text is unchanged and is now true. The Assign button on a board card is overlaid top-right (absolute, opacity 0 until hover/focus) so it takes no height. The "Queued" status line is dropped when the task's updatedAt changes, which brings the button back if the write never applied (taskVersion prop on the action).
Verified: pnpm -r typecheck exit 0 and pnpm -r build plus pnpm -r test exit 0 (web 452, core 1437 passed with 4 skipped, daemon 336). My first typecheck run failed because it ran before core was rebuilt; it passed after the build. New tests: the hook fires once on return to base and not while on base or off it; a throwing hook goes to onError without stopping the watcher; the CSS overlay rule is present; the queued line disappears and the button returns when taskVersion changes. The factoryd wiring to flushHeld() has no test of its own, and the real flush with a real adapter and branch switch was not run here. Lint was not run: no package defines a lint script.
Left: Live check by verify: hold a write with main off base, return main, and see the task become assigned without another write (s144); look at an unhovered card screenshot for the gap (s126); run the board and task-page journeys (s76). Lint cannot be run because the repo has no lint script (s143).

Round 4:
Changed: factoryd's handler for main returning to its base branch now uses a new replayHeldWrites function (packages/daemon/src/held-writes.ts). When flushHeld() returns an error it logs at error level with the path, how many writes were flushed, how many remain and the reason. A successful flush still logs at info, and nothing is logged when no writes were held.
Verified: pnpm -r typecheck exits 0. pnpm -r test exits 0; the daemon package ran 345 tests. The new held-writes.test.ts covers the failed replay (error log with the expected fields), a successful flush (info) and an empty queue (no log). I did not run a real failing replay in a live factoryd.
Left: Live checks stay with verify: the other-assignee merge in the real app (s206) and the open-run 409 over HTTP (s207, s76). The repo has no lint script, so lint cannot be run.

Review: nothing blocked merging. I found no new problems this round. The failed-replay logging (s197) is fixed and tested. Verify's live evidence closes the earlier verification gaps (s76), and the held-write choice from round 2 no longer applies because main returning to its base branch now replays held writes automatically.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-1-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
