---
id: TASK-99
title: 'ux: show which tasks are assigned to @factory'
status: Done
assignee:
  - '@factory'
created_date: '2026-12-10T05:12:00Z'
updated_date: '2026-12-11T03:31:03Z'
labels: []
dependencies: []
priority: high
---

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 65 verification plan

### Implementation plan

The task file is empty (no description, no acceptance criteria), so this plan reads it as: the board cards and the task page should show which tasks have `@factory` among their assignees. The data is already there: `TaskItem.assignees` (packages/web/src/lib/types.ts) arrives for board cards, and `TaskResponse.task` carries it for the task page. This is a web-only change; no daemon or core change.

## Mockup for review (answers the operator's comment)

I have read-only tools, so I cannot save an HTML file or screenshot. The mockup is written out here from the real markup in TaskCard.tsx, TaskPage.tsx and styles.css. If you want a rendered picture, say so at approval: the first implementation step can be a static HTML page plus a Playwright screenshot of the three cases below, before any component code.

*Chip look.* Same shape as the existing chips (pill, 0.8rem, 1px border). A purple tint, which no existing chip uses (project is blue, run is light blue, needs-you is orange, done is green). Text `@factory`, tooltip "Assigned to @factory".

- background `#efe7fb`, border `#c9b6ee`, text `#3f2a73` (dark purple on pale purple, well above 4.5:1 contrast).

*Board card, assigned, no run (To Do or Done column).* The chip goes at the end of the card head, after the priority chip and before the status chip (the status chip appears only on the project-less mixed views).

```
+--------------------------------------------------+
| TASK-1  (vf-demo) (high) (@factory)              |
| Add retry to the upload client                   |
+--------------------------------------------------+
```

*Board card, assigned, with an open run (blocked, needs you).* The chip stays in the head; the run chips stay in the run row below, so the two do not mix.

```
+==================================================+   orange border (card-needs-you)
| TASK-5  (vf-demo) (medium) (@factory)            |
| Rename the config loader                         |
| (Blocked) step: implement  run 1  (into main) $0.12 |
| [Retry] [Cancel]                                 |
+==================================================+
```

*Board card, not assigned to @factory, or assigned only to someone else (for example `@alice`).* No chip; the card is unchanged from today.

```
+--------------------------------------------------+
| TASK-2  (vf-demo)                                |
| Update the README                                |
+--------------------------------------------------+
```

*Task page header.* The chip sits after the status chip in the h2.

```
TASK-1 Add retry to the upload client (vf-demo) (To Do) (@factory)
Back to the vf-demo board
```

Parentheses stand for pill chips. Open design choices, defaults chosen unless you say otherwise: (a) purple rather than reusing the blue project tint; (b) text `@factory` rather than a robot icon, so it matches the Backlog assignee string and needs no icon asset; (c) chip on the card head rather than the run row, so it shows for tasks with no run.

## Steps

1. Add a helper in `packages/web/src/lib/` (new `assignee.ts`): `export const FACTORY_ASSIGNEE = "@factory"` and `isAssignedToFactory(assignees: readonly string[]): boolean` (exact match, as the trigger rule is exact). The constant mirrors `DEFAULT_TRIGGER_ASSIGNEE` in packages/core/src/config/schema.ts. The web app does not know a project's configured `trigger.assignee` (ProjectInfo does not carry it), so the default is used. Do not plumb the config through the API in this change; state that limit in the final summary.
2. Add one shared small component (`FactoryChip` in `packages/web/src/components/TaskParts.tsx`) that renders `<span className="chip chip-factory" title="Assigned to @factory">@factory</span>`, so the card and the header cannot drift apart.
3. `packages/web/src/components/TaskCard.tsx`: in `.card-head`, after the priority chip and before the status chip, render the chip when `isAssignedToFactory(task.assignees)`. Show it whether or not the card has an open run. Update the doc comment on the component.
4. `packages/web/src/components/TaskPage.tsx`: in `Header`, render the chip after the status chip using `task.task.assignees`.
5. `packages/web/src/styles.css`: add `.chip-factory` (colours above) next to `.chip-run`; check it reads on a `card-needs-you` card and in a narrow window.
6. Tests (vitest, `react-dom/server`, as in `TaskCard.test.tsx`): TaskCard shows `@factory` when assignees include it; not for empty assignees or only `@alice`; shows it with and without an open run; shows it for `["@alice", "@factory"]`. Unit test for `isAssignedToFactory` (including `@Factory` not matching). A Header or TaskParts test for the task page chip. Update `.claude/skills/verify-factory/features/board.md` and `task-page.md` (if present) with the `.chip-factory` handle; add a line to `_memory/basicTruths/repoStructure.md` since a new file is added to web `lib/`.
7. Run `pnpm -r typecheck`, `pnpm -r test` and `pnpm -r build`.

Open point for the operator: the task has no description. If more was meant (a board filter or "@factory only" toggle, a count in the Needs you strip, or honouring a per-project trigger assignee), say so at approval; this plan covers the chip on card and task page only.

### Verification plan

The task has no acceptance criteria and no definition of done items, so these checks cover the plan's own goals, numbered by the implementation steps they prove.

### Mockup review (comment on version 1)
- The mockup is in the implementation plan as text. If the operator asks for a rendered version, the implementer will attach a Playwright screenshot of a static page with the three card cases and the header. After implementation, the real screenshots from the running app (below) will be compared with the mockup: chip position, purple tint, no wrapping.

### Unit and build checks (steps 1 to 4, 6, 7)
- Run `pnpm -r typecheck`, `pnpm -r test`, `pnpm -r build` and keep the output. The new tests (card chip present for `@factory`, absent for empty or other assignees, present with and without an open run, `isAssignedToFactory` cases including several assignees and `@Factory`, and the task page header chip) must pass. Existing TaskCard, NeedsYou and TaskParts tests must still pass.

### Running app (skill: verify-factory; step 5 styling and steps 3 and 4)
- Run `$S/launch.sh --evidence-dir <dir outside the scratch root>`, then `$S/doctor.sh` and expect all PASS (the version check proves the build is current).
- Seeded tasks TASK-1 to TASK-6 have no `@factory` assignee. Run `$S/drive.py snap / board-before --focus ".lane"` as the baseline: no `.chip-factory` anywhere.
- Assign tasks in columns that do not start a run: `backlog task edit 1 -a @factory` (To Do) and `backlog task edit 6 -a @factory` (Done), run in `/tmp/verify-factory/runs/<id>/projects/vf-demo`, the way a user would. Leave TASK-2 unassigned and give another task `-a @alice` as negative cases. Do not put an assigned task in Up Next, since that starts an agent run. Confirm with `sqlite3 -readonly <home>/state.db "select id, task_id, state from runs"` that no run started.
- Take `$S/drive.py snap / board-after --focus ".lane"`; expect `@factory` chips on TASK-1 and TASK-6 only, purple, after the priority chip. View the `-full.png` and compare with the mockup; check the ARIA snapshot and that page health shows no error banner or console errors. Also check `/p/vf-demo` and `/?sort=priority`.
- Take `$S/drive.py snap /p/vf-demo/t/TASK-1 task1 --focus ".task-header"` and the same for TASK-2; expect the chip after the status chip only on TASK-1.
- Live update: unassign TASK-1 with `backlog task edit 1 -a ""` and re-snap the board; the chip must disappear (SSE refresh). Use `$S/drive.py api` on the project tasks endpoint to show the `assignees` value behind the screen.
- Run `$S/drive.py journey board` and `journey task-page` as regression checks.
- Agent check (expected cost about $0.1 to $0.2, at most $0.50 from the scratch cap; inside the $2 allowance): `$S/seed-agent-task.sh blocked` creates a task assigned to `@factory` with a run; snap the board and confirm the chip sits in the card head while the run chips stay in the run row, on the orange needs-you card, matching the second mockup. Run `journey blocked-run` as the regression check.
- Narrow window: take one snapshot at a narrow viewport and confirm the card head does not break badly with id, project, priority and `@factory` chips.
- Run `$S/cleanup.sh`, then confirm the scratch port is no longer listening, port 4747 is unchanged, and the evidence folder still lists the files.

### Edge cases
- Several assignees including `@factory`; `@Factory` (exact match, no chip); no assignees; a disabled project's board.
- Known limit to state in the report: a project whose `factory.yml` sets a different `trigger.assignee` still shows the chip for `@factory` only.

<!-- factory:end run 65 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 9be3f5b0-f63b-4028-bc75-ef980179210a:
Changed: Board cards and the task page header now show a purple `@factory` chip when `@factory` is among the task's assignees. The match is exact, so `@Factory` gets no chip. New files: `lib/assignee.ts` (`FACTORY_ASSIGNEE` and `isAssignedToFactory`, which also accepts a missing list) and a shared `FactoryChip` in `TaskParts.tsx`. `TaskCard` puts the chip in the card head after the priority chip, whether or not the card has a run. The task page `Header` shows it after the status chip, and I exported `Header` so tests can render it. `.chip-factory` is in `styles.css`. I also updated the `board.md` and `task-page.md` handles in the verify-factory skill and added the new lib file to `repoStructure.md`. Committed on the branch as 3827001.
Verified: `pnpm -r typecheck` reported no errors, `pnpm -r build` succeeded, and `pnpm -r test` passed in all three packages (web 318, core 845 with 3 skipped, daemon 267). The first test run failed 6 existing task page tests because their fixtures omit `assignees`; making the helper tolerate a missing list fixed them. The new tests cover the card with `@factory`, with `["@alice", "@factory"]`, with no assignees, with only `@alice`, with `@Factory`, and with and without an open run. They also cover the task page header and `isAssignedToFactory`.
Left: The running-app checks in the verification plan were not run: board screenshots, the live unassign update, the blocked-run card, the narrow window, and the purple tint on an orange needs-you card. The plan left those to the verify step. The web app uses the default `@factory` assignee only, so a project whose `factory.yml` sets a different `trigger.assignee` still shows the chip for `@factory` and not for its own trigger name. The task file has no description, so the plan's reading stands: a chip on the card and the task page only, with no filter, no Needs you count and no per-project trigger assignee.
Evidence: /Users/josh/.factory/runs/65/evidence/typecheck.log: `pnpm -r typecheck` output, no errors.
/Users/josh/.factory/runs/65/evidence/test.log: `pnpm -r test` output, all tests passing in web, core and daemon.
/Users/josh/.factory/runs/65/evidence/build.log: `pnpm -r build` output, build succeeded.

Review of run 65 by opus: nothing blocks merging
The @factory chip on board cards and the task page header is implemented correctly, uses the same exact-match check as the core trigger rule, and has unit tests. Two non-blocking fixes are worth making: FactoryChip was inserted between runRoute and its doc comment in TaskParts.tsx, so runRoute lost its comment, and the repoStructure.md edit garbled a sentence so that evidence.test.ts is paired with diff.ts.

Evidence for run 65: 8 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-99?run=65
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-11T03:03:36Z

---

executor: factory
run: 65
plan: waiting for approval

---

author: factory
created: 2026-12-11T03:05:33Z

---

executor: factory
run: 65
plan: sent back by web; revising to version 2
comment: make a mockup for me to review

---

author: factory
created: 2026-12-11T03:06:04Z

---

executor: factory
run: 65
plan: waiting for approval

---

author: factory
created: 2026-12-11T03:06:28Z

---

executor: factory
run: 65
plan: approved by web

---

author: factory
created: 2026-12-11T03:06:29Z

---

executor: factory 5eb57de-dirty
run: 65
starting: implement

---

author: factory
created: 2026-12-11T03:31:00Z

---

executor: factory
run: 65
merged: 41cec2e8337e1ed75a79a324039d20e96e4dc991
branch: main
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 65 (branch factory/TASK-99-r1) into main as commit 41cec2e8337e1ed75a79a324039d20e96e4dc991.

Changed: Board cards and the task page header now show a purple `@factory` chip when `@factory` is among the task's assignees. The match is exact, so `@Factory` gets no chip. New files: `lib/assignee.ts` (`FACTORY_ASSIGNEE` and `isAssignedToFactory`, which also accepts a missing list) and a shared `FactoryChip` in `TaskParts.tsx`. `TaskCard` puts the chip in the card head after the priority chip, whether or not the card has a run. The task page `Header` shows it after the status chip, and I exported `Header` so tests can render it. `.chip-factory` is in `styles.css`. I also updated the `board.md` and `task-page.md` handles in the verify-factory skill and added the new lib file to `repoStructure.md`. Committed on the branch as 3827001.
Verified: `pnpm -r typecheck` reported no errors, `pnpm -r build` succeeded, and `pnpm -r test` passed in all three packages (web 318, core 845 with 3 skipped, daemon 267). The first test run failed 6 existing task page tests because their fixtures omit `assignees`; making the helper tolerate a missing list fixed them. The new tests cover the card with `@factory`, with `["@alice", "@factory"]`, with no assignees, with only `@alice`, with `@Factory`, and with and without an open run. They also cover the task page header and `isAssignedToFactory`.
Left: The running-app checks in the verification plan were not run: board screenshots, the live unassign update, the blocked-run card, the narrow window, and the purple tint on an orange needs-you card. The plan left those to the verify step. The web app uses the default `@factory` assignee only, so a project whose `factory.yml` sets a different `trigger.assignee` still shows the chip for `@factory` and not for its own trigger name. The task file has no description, so the plan's reading stands: a chip on the card and the task page only, with no filter, no Needs you count and no per-project trigger assignee.

Review: nothing blocked merging. The @factory chip on board cards and the task page header is implemented correctly, uses the same exact-match check as the core trigger rule, and has unit tests. Two non-blocking fixes are worth making: FactoryChip was inserted between runRoute and its doc comment in TaskParts.tsx, so runRoute lost its comment, and the repoStructure.md edit garbled a sentence so that evidence.test.ts is paired with diff.ts.
<!-- SECTION:FINAL_SUMMARY:END -->
