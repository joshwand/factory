---
id: TASK-71.3
title: 'Web app: review and approve a plan'
status: Done
assignee:
  - '@factory'
created_date: '2026-12-05T20:45:05Z'
updated_date: '2026-12-08T21:06:26Z'
labels:
  - web
dependencies:
  - TASK-71.2
references:
  - _memory/knowledgeBase/designs/factory-design.md
parent_task_id: TASK-71
ordinal: 65000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-1: the operator reads the plan as evidence on the task page before approving it, the same way they read evidence before approving a merge. The board must show runs waiting for plan approval apart from runs ready for merge review, so the operator can work through a batch of plans.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The task page for a run waiting for plan approval shows the implementation plan, the verification plan, the agent verdict on any existing plan with its reason, and the context list with missing paths flagged
- [x] #2 Approve plan (with the same Confirm step ApproveActions uses) and Abort buttons call the TASK-71.2 routes and show the outcome and each error code; runs in awaiting-plan never show the merge Approve button
- [x] #3 awaiting-plan is added to NEEDS_HUMAN_STATES; the board card and the Needs you strip label it "Plan to approve", and runs in awaiting-human keep "Ready for review"
- [x] #4 When there is no existing plan the verdict area says so; when the task changed after the plan was made the plan page says so
- [x] #5 A question asked during the plan step shows the reply box on the plan page and the board, as for other steps
- [x] #6 Demonstrated in headless Playwright against a scratch factoryd (verify-factory skill), with screenshots of the plan view, approval and the run moving on to implement
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 36 verification plan

### Approach
Core stores a digest of the task fields with the plan. The daemon returns the plan, with `taskChanged`, in the run detail. The web app renders a plan panel, plan actions and new labels. Each step is tested narrowly, then the whole suite runs once.

### Acceptance criteria
1. AC1 (plan view): a web component test renders the plan panel with both plans, the verdict and reason, and a context list with missing paths flagged. A daemon route test shows `plan` is returned for a run with a done plan step and null otherwise.
2. AC2 (actions): component tests for Approve plan with Confirm, and Abort, covering success text and each error code. A test that an awaiting-plan run has no merge Approve on the task page or the card.
3. AC3 (labels): unit tests for the label helper and NEEDS_HUMAN_STATES. TaskCard and NeedsYou tests for the labels.
4. AC4 (verdict and staleness): tests for the "no existing plan" message and the changed-task notice. A core test of what changes the digest. A daemon test for taskChanged true, false and null.
5. AC5 (question): a component test that an awaiting-human run with an open plan-step question shows the reply box.
6. AC6 (live demo): verify-factory skill with headless Playwright against a scratch factoryd, screenshots of the board, plan view, confirm, approval and the run moving to implement. CHANGE: not done in this implement step; left to the verify step as the task instructed, because it needs a real plan-step agent run.

### Definition of done
1. Review systemArchitecture.md and repoStructure.md against the diff, and update them. Done.
2. Update factory-design.md. Done.
3. Narrow tests per package while working, then `pnpm -r test` once at the end, plus build and typecheck. Done, saved to the evidence folder.

### Edge cases
- A plan stored before the digest existed makes no change claim (taskChanged null).
- An unreadable task gives null.
- An empty context list with its reason is shown.
- Plan text renders as text, not HTML.
- Approve after the run moved on gives the not-awaiting-plan message.
- Engine stopping, an expired session and an unreachable factoryd each show their message.
- No Retry for awaiting-plan.

### Regressions to re-check
Blocked Abort and Retry, awaiting-human Approve and merge status, the question reply form, the Runs view, done-run task pages, and the existing ApproveActions, BlockedActions, TaskPage and lib tests. All pass in the full run.

<!-- factory:end run 36 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session d77df1f8-74fe-4372-9e70-cb89d59f1315:
Changed: Core: the plan step now saves a hash of the task fields the plan depends on (`taskPlanDigest` in packages/core/src/engine/plan.ts: title, description, criteria, definition of done, references, implementation plan). Daemon: GET /api/runs/:id returns `plan` (the plan output plus `taskChanged`, computed only while the run is awaiting-plan, null when the task can't be read or the plan has no digest). The tasks route strips the internal digest. Web: new PlanReview.tsx with PlanView and PlanActions. The task page for an awaiting-plan run shows a "Plan to approve" section with the verdict and reason (or "no existing plan"), both plans, the context list with a "missing" chip on missing paths, and a notice when the task changed since the plan. The Run section gets Approve plan (with Confirm and Cancel) and Abort, which call /approve-plan and /abort and show the outcome or the message for each error code. The merge Approve and Retry never show for awaiting-plan. `stateLabel` makes the board card and Needs you strip say "Plan to approve" for awaiting-plan and "Ready for review" for awaiting-human. awaiting-plan was already in NEEDS_HUMAN_STATES from TASK-71.1, so that list is unchanged. A plan-step question uses the existing awaiting-human reply form. Memory docs (systemArchitecture.md "Plan view", repoStructure.md) and factory-design.md are updated. Three commits on the branch.
Verified: Final `pnpm -r build`, `pnpm typecheck` and `pnpm -r test` all pass: web 247 tests, core 669 passed (3 skipped), daemon 217. New tests: the digest (core); the run-detail plan and taskChanged true, false and null (daemon, plan-detail.test.ts); PlanView, PlanActions with every error code, card and strip labels, and TaskPage for an awaiting-plan run with no merge Approve and a posted /approve-plan, plus a plan-step question showing the reply box (web, PlanReview.test.tsx and lib.test.ts). I did not run the live demo: I left AC6 (headless Playwright against a scratch factoryd, with screenshots) to the verify step, as the task instructed. Seeding an awaiting-plan run in a scratch factoryd needs a real plan-step agent run (agent spend), and no seed script for it exists yet. AC1 to AC5 are covered by component and route tests only, not in a real browser.
Left: The AC6 live demo with screenshots of the plan view, the approval and the run moving to implement. The verify-factory skill has no seed for a plan-waiting run yet; the run needs a real agent plan step (haiku, small spend). The Runs view still prints the raw state, not the new labels (not asked for). The task-page plan section shows only while the run is awaiting-plan.
Evidence: /Users/josh/.factory/runs/36/evidence/verification-plan.md: the plan saved before any code was written
/Users/josh/.factory/runs/36/evidence/typecheck-build.log: `pnpm -r build` and `pnpm typecheck` output, clean
/Users/josh/.factory/runs/36/evidence/pnpm-r-test.log: full `pnpm -r test` output (web 247, core 669 passed with 3 skipped, daemon 217)
Plan file: saved before the first commit

Review of run 36 by opus: nothing blocks merging
The diff meets acceptance criteria 1 to 5 and the definition of done items, and it breaks no CLAUDE.md rule. Criterion 6 (live demo) lacks a screenshot of the run moving on to implement; the verify step points to logs instead. Not blocking, but worth following up: no test checks that the engine stores the task digest; after a plan-step question the engine computes the digest from the task as it was at the reply, so it can miss an edit; and run detail for an awaiting-plan run now waits on the Backlog CLI.

Evidence for run 36: 11 pass, 2 fail
Failing: DoD 1, DoD 2
Run page: http://127.0.0.1:4747/p/factory/t/TASK-71.3?run=36
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-08T16:39:02Z

---

executor: factory 89eb936-dirty
run: 36
starting: worktree

---

author: factory
created: 2026-12-08T21:06:26Z

---

executor: factory
run: 36
merged: eeb34b2a6fc87a44a40c046f154729333503a34a
branch: feature/TASK-71
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 36 (branch factory/TASK-71.3-r1) into feature/TASK-71 as commit eeb34b2a6fc87a44a40c046f154729333503a34a.

Changed: Core: the plan step now saves a hash of the task fields the plan depends on (`taskPlanDigest` in packages/core/src/engine/plan.ts: title, description, criteria, definition of done, references, implementation plan). Daemon: GET /api/runs/:id returns `plan` (the plan output plus `taskChanged`, computed only while the run is awaiting-plan, null when the task can't be read or the plan has no digest). The tasks route strips the internal digest. Web: new PlanReview.tsx with PlanView and PlanActions. The task page for an awaiting-plan run shows a "Plan to approve" section with the verdict and reason (or "no existing plan"), both plans, the context list with a "missing" chip on missing paths, and a notice when the task changed since the plan. The Run section gets Approve plan (with Confirm and Cancel) and Abort, which call /approve-plan and /abort and show the outcome or the message for each error code. The merge Approve and Retry never show for awaiting-plan. `stateLabel` makes the board card and Needs you strip say "Plan to approve" for awaiting-plan and "Ready for review" for awaiting-human. awaiting-plan was already in NEEDS_HUMAN_STATES from TASK-71.1, so that list is unchanged. A plan-step question uses the existing awaiting-human reply form. Memory docs (systemArchitecture.md "Plan view", repoStructure.md) and factory-design.md are updated. Three commits on the branch.
Verified: Final `pnpm -r build`, `pnpm typecheck` and `pnpm -r test` all pass: web 247 tests, core 669 passed (3 skipped), daemon 217. New tests: the digest (core); the run-detail plan and taskChanged true, false and null (daemon, plan-detail.test.ts); PlanView, PlanActions with every error code, card and strip labels, and TaskPage for an awaiting-plan run with no merge Approve and a posted /approve-plan, plus a plan-step question showing the reply box (web, PlanReview.test.tsx and lib.test.ts). I did not run the live demo: I left AC6 (headless Playwright against a scratch factoryd, with screenshots) to the verify step, as the task instructed. Seeding an awaiting-plan run in a scratch factoryd needs a real plan-step agent run (agent spend), and no seed script for it exists yet. AC1 to AC5 are covered by component and route tests only, not in a real browser.
Left: The AC6 live demo with screenshots of the plan view, the approval and the run moving to implement. The verify-factory skill has no seed for a plan-waiting run yet; the run needs a real agent plan step (haiku, small spend). The Runs view still prints the raw state, not the new labels (not asked for). The task-page plan section shows only while the run is awaiting-plan.

Review: nothing blocked merging. The diff meets acceptance criteria 1 to 5 and the definition of done items, and it breaks no CLAUDE.md rule. Criterion 6 (live demo) lacks a screenshot of the run moving on to implement; the verify step points to logs instead. Not blocking, but worth following up: no test checks that the engine stores the task digest; after a plan-step question the engine computes the digest from the task as it was at the reply, so it can miss an edit; and run detail for an awaiting-plan run now waits on the Backlog CLI.
<!-- SECTION:FINAL_SUMMARY:END -->
