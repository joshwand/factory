---
id: TASK-139
title: action to explicitly assign a non-done task to factory
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-22T22:01:00Z'
updated_date: '2026-12-22T22:10:07Z'
labels:
  - factory:claimed
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
according to the critera in factory.yaml.

button on card in board view (visible only on hover) and in task view (if not done and not assigned already).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A board card for a non-done, unassigned task with no open run shows an 'Assign to factory' button only while hovered or focused, and no card for a done, already-assigned or open-run task shows it
- [ ] #2 The task page header shows the 'Assign to factory' button for a task that is not done, not assigned to factory and has no open run, and does not show it otherwise
- [ ] #3 Clicking the button adds the project's trigger assignee from factory.yml to the task's assignees (keeping others) and sets the task to the ready status, so the watcher queues a run
- [ ] #4 The server takes the assignee and ready status from the project's factory.yml, and the new POST route refuses a done task, an already assigned task, a task with an open run (409), an unknown task (404) and a malformed id (400) without changing the task
- [ ] #5 When the main checkout is off its base branch the change is held and the UI says it is queued instead of reporting success; a failed request shows its error and leaves the button usable
- [ ] #6 After a successful click the button disappears and the @factory chip shows on the card and on the task page without a manual reload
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
<!-- COMMENTS:END -->
