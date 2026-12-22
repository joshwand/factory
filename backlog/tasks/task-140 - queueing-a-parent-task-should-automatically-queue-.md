---
id: TASK-140
title: queueing a parent task should automatically queue child tasks
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-22T22:03:00Z'
updated_date: '2026-12-22T22:18:19Z'
labels:
  - factory:claimed
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
i should be able to assign a whole feature to factory. probably needs elaboration.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Factory should assign @factory to each eligible subtask of a parent, and move it to the ready status, when the parent newly becomes ready with @factory, so each subtask queues a run
- [ ] #2 Nested subtasks of the parent should be queued as well as direct ones
- [ ] #3 Subtasks that are Done, archived, labelled no-feature-branch, assigned to someone else, or already in progress or review should not be changed, and the parent's hold message should name the skipped ones
- [ ] #4 Factory should queue the subtasks only once, when the parent enters ready: a repeat watcher emission, a restart, a subtask the operator unassigned or moved back, and a subtask added later should not be queued
- [ ] #5 The parent should keep waiting until all its subtasks are Done and then get its feature merge run, as before
- [ ] #6 A parent labelled no-feature-branch should queue no subtasks, and a failed write to a subtask should be logged without changing any run
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 117 verification plan

### Implementation plan

1. packages/core/src/watcher/trigger.ts: add a pure `subtasksToQueue(rule, optOutLabel, parent, allTasks)` returning `{ queue: TaskSummary[]; skipped: {id, status, reason}[] }` over descendants of the parent (recursive over `parentTaskId`). Queue a descendant that is not in the done status, has no opt-out label and no opted-out ancestor below the parent, is not in the active or review status, is in neither the ready status already with @factory, and has either no assignees or only @factory. Skip (with a reason) ones with another assignee or in the active, review statuses. Statuses come from `triggerRuleFor`/`config.statusMap`, no hard-coded names.
2. packages/core/src/watcher/evaluate.ts: in `applyTaskList`, for each parent id in `entered` that has any subtasks and no opt-out label, compute `subtasksToQueue` and return `cascades: { parentId, taskIds }[]` in `ApplyTaskListResult` (only when `previous` exists, i.e. a real diff, so re-evaluations without a diff and repeat emissions never cascade; `entered` is relative to the stored snapshot, which is what makes it once). Add skipped subtasks and reasons to the `subtasks-open` hold message/details.
3. packages/core/src/watcher/project-watcher.ts and manager.ts: add an `onSubtaskCascade` option called from `report`, like `onPlanApprovedByHand`.
4. packages/daemon/src/factoryd.ts (engine-host.ts if the adapter lives there): wire it to the project's BacklogAdapter, per subtask `setAssignees(id, [...existing, assignee])` then `setStatus(id, readyStatus)`; log failures at warn with project, parent and task ids; never throw into the watcher.
5. Tests: trigger/watcher tests for each rule (Done, archived-not-listed, opt-out label on subtask and parent, other assignee, In Progress, nested, already @factory in To Do, already ready), none on a repeat emission, none on a re-evaluation without diff, a second cascade after the parent leaves and re-enters ready; a daemon test that the cascade writes assignee and status via a fake adapter and survives a write failure.
6. Docs: update the Feature merge run paragraph in `_memory/basicTruths/systemArchitecture.md` and the Feature branches section of `_memory/knowledgeBase/designs/factory-design.md`, with the rejected alternatives (implicit trigger without writes, direct-only, overwriting assignees, repeating on every evaluation, a settings switch).

### Verification plan

### Approach
Unit tests cover each rule. One live check in a scratch project (skill verify-factory: `launch.sh`, the `backlog` CLI in the scratch project to create and move tasks, `drive.py api /api/runs` and `snap`, then `cleanup.sh`) shows the real watcher queue the subtasks. Runs stop at awaiting-plan and no plan is approved, so spend is about $0.10 at most per run started, well under the $2 allowance (the plan step itself is an agent run on Haiku, capped at $0.50 per run; with 3 subtasks expect under $0.60 total, or less if the scratch is torn down early).

### Acceptance criteria (all new)
1. Test; observed live: parent entering ready with @factory gets each eligible subtask assigned @factory and moved to ready, and each gets a run.
2. Test: nested subtasks included.
3. Test; observed live: Done, opt-out-labelled, other-assignee and in-progress or review subtasks unchanged and named in the hold message.
4. Test: repeat emission, no-diff re-evaluation, an unassigned or moved-back subtask and a subtask added later are not queued; leaving and re-entering ready cascades again.
5. Test and observed: the parent stays held and later gets its feature merge run (existing engine tests stay green).
6. Test: opt-out label on the parent cascades nothing; a failed write is logged and changes no run.

Re-check nearby: existing watcher.test.ts, feature merge run tests in engine.test.ts, dependency holds between subtasks, the concurrency limit across queued subtasks. Run `pnpm -r build` and `pnpm -r test` and show output.

### Scenarios

1. Assign a feature to factory
   - One-line spec: Moving a parent with subtasks to Up Next with @factory queues its subtasks.
   - Steps:
     1. Launch the scratch instance and create a parent with two subtasks, one with a nested subtask, all in To Do and unassigned.
     2. Assign the parent to @factory and set it to Up Next with the backlog CLI.
     3. Check each eligible subtask file has @factory and Up Next, and GET /api/runs shows a run per subtask.
     4. Check the parent has no run and its hold names the open subtasks.
2. Subtasks that are left alone
   - One-line spec: Done, other-assignee, in-progress and opt-out subtasks are not touched.
   - Steps:
     1. Create subtasks that are Done, assigned to @someone, In Progress, and one labelled no-feature-branch.
     2. Queue the parent.
     3. Check none of those files changed and the hold message names the skipped ones.
3. Once only
   - One-line spec: A subtask unassigned after the cascade, or added later, stays unqueued.
   - Steps:
     1. After the cascade, unassign one subtask and add a new subtask.
     2. Wait for the next watcher emission and check neither is queued.
4. Parent opted out
   - One-line spec: A parent labelled no-feature-branch cascades nothing.
   - Steps:
     1. Label the parent, queue it, and check the subtasks are unchanged.

### Expected methods

- AC 1: observed
- AC 2: test
- AC 3: observed
- AC 4: test
- AC 5: test
- AC 6: test

<!-- factory:end run 117 plan -->
<!-- SECTION:PLAN:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-22T22:05:02Z

---

executor: factory
run: 117
question: TASK-140 plan: three choices the code doesn't settle.

What I found. A run starts only for a task in the ready status ("Up Next" via statusMap) with assignee @factory (`decideTrigger`, packages/core/src/watcher/trigger.ts). A parent in that state with open subtasks gets the hold `subtasks-open` and waits until every subtask is Done or archived, then runs as the feature merge run. Today nobody queues the subtasks: you must assign and move each one by hand. The only entry point is the Backlog watcher (a hand edit in the Backlog TUI, CLI or file). The web app and `factory` CLI have no assign or move action, so they are not affected.

Proposed: when a parent newly becomes ready + @factory, factory writes to each of its not-yet-queued subtasks (adds @factory and sets the ready status through BacklogAdapter, so each subtask enters the normal trigger). Subtask dependencies, concurrency and priority order then work as they do today.

Q1. Which subtasks does factory touch?
 A (recommended): direct and nested subtasks, skipping any that are Done, archived, or labelled with the opt-out label `no-feature-branch`. A subtask that is already assigned to someone other than @factory or already past ready (In Progress, Pending Review) is left alone, and the hold message names it. A subtask already assigned to @factory but in To Do gets moved to ready.
 B: direct subtasks only; a nested parent has to be queued itself.
 C: touch every non-Done subtask whatever its status or assignee (overwrites a human's assignee).

Q2. A subtask created under the parent after the parent was queued, or a subtask that the operator moves back to To Do: should factory queue it too (the rule applies on every evaluation while the parent is still queued or holding), or only once, at the moment the parent enters ready (recommended: only the moment the parent enters ready and when factory restarts with the parent still holding, so a task you deliberately unassign is not re-queued)?

Q3. Should this be on for every project with no setting (recommended; opt-out is the existing `no-feature-branch` label on the parent), or behind a new factory.yml switch that defaults to off?

Reply with e.g. "Q1 A, Q2 recommended, Q3 recommended", or tell me what you want changed.

---

author: factory
created: 2026-12-22T22:07:04Z

---

executor: factory
run: 117
reply: 1A 2 just once 3 yes

---

author: factory
created: 2026-12-22T22:07:30Z

---

executor: factory
run: 117
plan: waiting for approval

---

author: factory
created: 2026-12-22T22:10:21Z

---

executor: factory
run: 117
plan: approved by web
acceptance criteria proposed to add:
- Factory should assign @factory to each eligible subtask of a parent, and move it to the ready status, when the parent newly becomes ready with @factory, so each subtask queues a run
- Nested subtasks of the parent should be queued as well as direct ones
- Subtasks that are Done, archived, labelled no-feature-branch, assigned to someone else, or already in progress or review should not be changed, and the parent's hold message should name the skipped ones
- Factory should queue the subtasks only once, when the parent enters ready: a repeat watcher emission, a restart, a subtask the operator unassigned or moved back, and a subtask added later should not be queued
- The parent should keep waiting until all its subtasks are Done and then get its feature merge run, as before
- A parent labelled no-feature-branch should queue no subtasks, and a failed write to a subtask should be logged without changing any run

---
<!-- COMMENTS:END -->
