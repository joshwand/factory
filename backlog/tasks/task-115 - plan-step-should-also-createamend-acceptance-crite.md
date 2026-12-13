---
id: TASK-115
title: plan step should also create/amend acceptance criteria
status: Done
assignee:
  - '@factory'
created_date: '2026-12-11T05:09:00Z'
updated_date: '2026-12-13T07:14:14Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
since these are needed later. if the task doesn't have them or they need improvement/fleshing out, the plan step should be able to add/amend them.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 72 verification plan

### Implementation plan

Design: the plan session stays read-only. It returns proposed acceptance criteria changes inside its structured result. The operator sees them in the plan review. Factory applies them to the task only when the plan is approved (the claim step, next to `writeApprovedPlan`). Until then the task is untouched, so the "task changed after this plan was made" warning (stored task digest) stays accurate, and a plan that is sent back or aborted never edits the task. Scope is acceptance criteria only (see the last paragraph).

1. `packages/core/src/engine/plan.ts`
   - Add an optional `criteriaChanges` field to `planOutputSchema` and `planStepOutputSchema`: `{ remove: [{ number, text }], add: [string] }`. `number` is the 1-based number of an existing criterion and `text` is its current text, so factory can refuse to remove the wrong item. Amending a criterion is one remove plus one add, because the Backlog CLI cannot edit one in place. When the existing criteria are fine the agent returns nothing.
   - Add `PLAN_CRITERIA_INSTRUCTION` to `buildPlanPrompt`: if the task has no acceptance criteria, or they are vague, untestable, duplicated or contradict the description, propose changes; keep wording that is already good; add only what the work needs; the operator approves the change together with the plan; do not run `backlog` commands. State the numbering rule: the verification plan numbers criteria as they will be after the changes (kept ones in order, then added ones) and marks which are new.
   - Update the field description and `PLAN_OUTPUT_INSTRUCTION` to mention `criteriaChanges`.
   - Add `criteriaChanges` to `PlanRevision` and the revision section of the prompt, so a send-back keeps the previous proposal in view.
   - Add a pure helper that validates a proposal against the task's current criteria (number in range, text matches) and returns what to remove and add.
2. `packages/core/src/backlog/queue.ts` and `adapter.ts`
   - New write op `edit-criteria { taskId, remove: [{number, text}], add: string[] }` and an adapter method `editCriteria`.
   - Apply it like `merge-plan`: inside each lock-retry attempt, read the task, drop removals whose text no longer sits at that number (already applied or edited by the operator), drop adds whose text already exists, then build one `backlog task edit` call with `--remove-ac` (highest number first) and `--ac` for each add. If nothing is left, do nothing. This makes a crash replay or a held-write replay safe: no duplicates, no wrong removals. An unreadable task is logged and dropped as for merge-plan. Confirm the flag names and the index behaviour with `backlog task edit --help` and the real-CLI integration test; the Backlog.md notes in `_memory/knowledgeBase/reference/backlog-md-facts.md` list `--ac` but the remove flag is not recorded anywhere in the repo.
3. `packages/core/src/engine/engine.ts`
   - In `plan()` store `criteriaChanges` with the step output (already spread from `output.value`; confirm it survives `saveStepOutput`).
   - In the claim step, after `writeApprovedPlan`, call a new `writeApprovedCriteria(runId, ctx)` that reads the latest done plan output and calls `ctx.backlog.editCriteria`. Unlike the plan text write, a failure here throws so the run blocks and a retry re-applies it safely; the criteria are needed by implement, verify and review. Add a task comment line in the plan-approved comment (`constants.ts`) listing criteria added and removed.
   - Check that implement, verify and review read the task fresh after the claim step (they build prompts from `s.task`), so they see the new criteria. If any caches the task from before the claim, re-read it.
4. `packages/daemon/src/http/api-routes.ts`: `planDetail` already spreads the stored plan; confirm `criteriaChanges` reaches the response and add it to the response typing if needed. Plan version entries in `versions` get it too.
5. `packages/web`: add `criteriaChanges` to `PlanDetail` in `src/lib/types.ts`; in `PlanView` (`PlanReview.tsx`) add a section "Acceptance criteria changes" listing removed items (struck, with their number) and added items, and a muted line when there are none. Show it for earlier versions too. Text rendered as text only.
6. Tests alongside each file: `plan.test.ts` (schema, prompt text, helper), `adapter.test.ts` and `adapter.integration.test.ts` (args, idempotent replay, real CLI add/remove/amend on a task with and without criteria), `engine.test.ts` (criteria applied at approval, not before; not applied on abort; replay after crash does not duplicate; failure blocks the run), `PlanReview.test.tsx`, `plan-detail.test.ts`.
7. Docs: add the behaviour to the plan step part of `_memory/knowledgeBase/designs/factory-design.md` and `.claude/skills/verify-factory/features/plan-approval.md` (a new sub-feature `plan-criteria`); add a `no-criteria` variant to `.claude/skills/verify-factory/scripts/seed-agent-task.sh` (a task with a description but no `--ac`).

Scope note: Definition of Done items are not changed. The task title and description speak only of acceptance criteria, and a later task can add the same mechanism for DoD. Say so if you want DoD included.

### Verification plan

Automated checks run with `pnpm -r test`, `pnpm -r build` and the repo's type check and lint. Live checks use the verify-factory skill (scratch factoryd, headless Playwright, `drive.py`).

Neither the task nor the plan lists acceptance criteria or Definition of Done items, so there are no numbers to cover. This run therefore verifies against the description: "the plan step should be able to add or amend acceptance criteria". If the operator adds criteria before the run, each gets a row below. Because this task has none, this plan itself is the first use of the feature, and the verify step should say so.

### Scenarios

1. Task with no criteria, plan proposes some
   - Spec: the operator sees the proposed criteria in the plan review and the task gets them on approval.
   - Steps: 1) seed a task with a description and no criteria, assigned to `@factory` in Up Next; 2) wait for `awaiting-plan`; 3) open `/p/vf-demo/t/<id>`; 4) read the "Acceptance criteria changes" section; 5) check the task file has no criteria yet; 6) click `Approve plan`, then `Confirm approve plan`; 7) check the task page and `backlog task view <id>` list the added criteria; 8) abort the run to stop spend.
2. Task with vague criteria, plan amends one
   - Spec: an amendment shows as a removal plus an addition and applies in one edit with the right item removed.
   - Steps: 1) seed a task with one vague and one good criterion; 2) wait for the plan; 3) read the changes; 4) approve; 5) check the good criterion is kept and the vague one replaced.
3. Task with good criteria, plan proposes nothing
   - Spec: the review says there are no changes and the task keeps its criteria untouched.
   - Steps: 1) use the existing `plain` seed task; 2) read the review; 3) approve; 4) compare the task file before and after.
4. Send back
   - Spec: a send-back keeps the previous proposal in view and nothing is written to the task.
   - Steps: 1) open an awaiting-plan run with a proposal; 2) choose `Send back` with feedback; 3) check the task file is unchanged; 4) read the new version's proposal.
5. Abort before approval
   - Spec: the task keeps its original criteria.
   - Steps: 1) open an awaiting-plan run with a proposal; 2) choose `Abort`; 3) check the task file.
6. Crash or retry after approval (error case)
   - Spec: applying the changes twice does not duplicate or remove the wrong item.
   - Steps: 1) apply an edit; 2) apply the same edit again; 3) edit a criterion by hand between the two; 4) check the result (automated).
7. The write fails (error case)
   - Spec: the run blocks with a reason instead of implementing against missing criteria.
   - Steps: 1) make the Backlog call fail in an engine test; 2) check the run state and block reason; 3) retry and check the changes apply once.
8. Main checkout off its base branch
   - Spec: the criteria edit is held and replayed in order with other held writes.
   - Steps: 1) switch the scratch checkout off base in an adapter test; 2) call `editCriteria`; 3) switch back and flush; 4) check the criteria.

### Live checks in the running app

Recipe: verify-factory skill. `$S/launch.sh`, `$S/doctor.sh`, `seed-agent-task.sh` with the new `no-criteria` variant, `drive.py snap /p/vf-demo/t/<id> plan-criteria --focus ".plan-view"` before and after approval (cropped, with `-full.png`), `drive.py api /api/runs/<id>` to show `plan.criteriaChanges`, `sqlite3 -readonly` on the step output, and `backlog task view` on the scratch task for the side effect. Then `$S/cleanup.sh`.

Expected cost: scenario 1 and scenario 3 each run only the plan step and the claim step before an abort, about $0.05 to $0.10 each on Haiku, so about $0.20 together, well inside the $2 allowance. If Haiku proposes nothing on the no-criteria task, record that as a failure of the prompt, not a pass; the automated tests cover the apply path regardless.

### Regressions to re-check

- `plan-to-review` journey (plan approval, then implement, verify, review) still reaches `Ready for review` for a task whose criteria are unchanged (about $0.22; total live spend then about $0.42).
- Existing plan review rendering: version chips, earlier versions, task-changed warning, context list.
- `mergePlan` still writes the approved plan text, and the plan-approved comment keeps its old lines.
- `taskPlanDigest` and the "task changed" warning are unchanged for a plan with no proposal.
- Held-write replay order in the adapter tests.

### Expected methods

No acceptance criteria or Definition of Done items are listed on the task, so none can be numbered. Methods for the description's requirement and for each scenario:

- Description requirement (plan step can add or amend acceptance criteria): observed (scenarios 1, 2 and 3 in the scratch app), test (adapter, engine and schema tests), read (prompt text and schema diff).
- Scenario 1: observed.
- Scenario 2: observed and test.
- Scenario 3: observed.
- Scenario 4: test, with the web rendering of a version observed.
- Scenario 5: test.
- Scenarios 6, 7 and 8: test.
- Regression re-checks: observed for `plan-to-review`, test for the rest.

<!-- factory:end run 72 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 61234681-8bb6-46ca-9ddc-23c72fd69b4d:
Changed: The plan step can now propose acceptance criteria changes. The plan session stays read-only and returns an optional `criteriaChanges` field: `remove` lists existing criteria by number and exact text, and `add` lists new single-line criteria. An amendment is one removal plus one addition. Factory checks the removals against the task's current criteria when the plan step ends and stores only the ones that match.

- **Prompt** (`plan.ts`): a new `PLAN_CRITERIA_INSTRUCTION` says when to propose changes and that nothing is written until approval. It also says the verification plan numbers criteria as they will be after the changes, with new ones marked.
- **Send back** (`plan.ts`, `engine.ts`): the previous proposal is shown again in the revision prompt.
- **Apply on approval** (`engine.ts`): the claim step calls the new `writeApprovedCriteria` after the plan text is written. A failure there blocks the run, and resuming the run re-applies it. The task is untouched while the plan waits, and also after a send back or an abort.
- **Backlog write** (`queue.ts`, `adapter.ts`): a new `edit-criteria` write and `adapter.editCriteria`. Inside each lock-retry attempt it re-reads the task and skips removals whose text no longer sits at that number and additions that already exist. It then makes one `backlog task edit` call with `--remove-ac` (highest number first) and `--ac`. A replay after a crash or a held write adds no duplicates and removes the wrong item never. It is held and replayed in order when the checkout is off base.
- **Task comment** (`constants.ts`): the plan-approved comment lists the criteria added and removed.
- **Daemon** (`api-routes.ts`): the plan version entries now carry `criteriaChanges`. The latest plan already did.
- **Web** (`PlanReview.tsx`, `types.ts`): the plan review has an "Acceptance criteria changes" section. Removed items are struck through with their number, added items are listed, and a muted line shows when there are none. Earlier versions show it too, and the text is rendered as text.
- **Docs and seed**: updated the factory design doc, the Backlog.md facts note (`--remove-ac` and `--ac` behaviour) and the `plan-criteria` sub-feature in `plan-approval.md`. Added a `no-criteria` variant to `seed-agent-task.sh`.

Everything is committed on the branch as 29ae05c.

Definition of Done items are not changed, as the plan scoped it.
Verified: `pnpm -r build`, `pnpm -r typecheck` and `pnpm -r test` all exited 0. The repo has no lint script, so no lint ran.

I ran the three checks before editing the docs and the seed script, and did not re-run them afterwards. Those edits touch no code; I ran `bash -n` on the seed script.

New automated tests:
- **Real Backlog CLI** (`adapter.integration.test.ts`): add to a task with no criteria, remove two at once, amend, replay with no change, and a stale removal. This confirmed that several `--remove-ac` flags in one call all use the numbers from before the edit.
- **Adapter** (`adapter.test.ts`): the arguments, skipping stale removals and existing additions, no call when empty, a re-read on each lock retry, and holding and replaying in order with other writes.
- **Engine** (`engine.test.ts`, 7 cases):
  - The proposal is stored, the task is untouched while the plan waits, and the comment lists the changes.
  - The changes are applied at claim and implement sees the new criteria.
  - An abort leaves the task alone.
  - A mismatched removal is dropped, and nothing is stored if nothing is left.
  - A claim step run again after a crash applies the changes once.
  - A failed write blocks the run, and `resumeRun` applies the changes once.
  - A send back shows the earlier proposal.
- **Schema, prompt and validation helper** (`plan.test.ts`), the web view (`PlanReview.test.tsx`) and the daemon response (`plan-detail.test.ts`).

I checked the `--remove-ac` behaviour against the installed Backlog CLI, with `backlog task edit --help` and the integration test.

I made no change to how implement, verify and review read the task. Implement and review read it fresh each step and evidence reads it fresh when it runs, and the engine test confirms implement sees the new criteria.

Not verified: the live checks in the plan. I did not run a scratch factoryd, headless Playwright, the `plan-to-review` journey, or any real model run. That means I have not checked that Haiku proposes criteria for a task without any, and the `plan-criteria` recipe is untested live. I also did not re-check the "task changed" warning and version chips live. Only the existing tests cover them, and they pass.
Left: Leave the live demonstration to the verify step:
- Use the verify-factory skill and the new `no-criteria` seed.
- Check scenarios 1 to 3 in the scratch app.
- Re-check the `plan-to-review` journey.
- If Haiku proposes nothing on `no-criteria`, record that as a prompt failure.

No background processes are running.
Evidence: /Users/josh/.factory/runs/72/evidence/build.log: `pnpm -r build`, exit 0
/Users/josh/.factory/runs/72/evidence/typecheck.log: `pnpm -r typecheck`, exit 0
/Users/josh/.factory/runs/72/evidence/tests.log: `pnpm -r test` across all packages, exit 0

Fix round 2 (merge conflict), session 61234681-8bb6-46ca-9ddc-23c72fd69b4d:
Changed: Resolved the one merge conflict, in `packages/core/src/engine/engine.test.ts`. Both sides had added an import there, so I kept `numberItems` (this task) and `storedVerifyReportSchema` (from main). I removed the conflict markers and committed the merge as 6bbd919. No other code changed.
Verified: After the merge, `pnpm -r build`, `pnpm -r typecheck` and `pnpm -r test` all exited 0. I also checked that no conflict markers remain in the file's imports.
Left: 
Evidence: /Users/josh/.factory/runs/72/evidence/round-2/build-typecheck.log: `pnpm -r build` and `pnpm -r typecheck` after the merge, exit 0
/Users/josh/.factory/runs/72/evidence/round-2/tests.log: `pnpm -r test` after the merge, exit 0

Review of run 72 by opus: nothing blocks merging
The diff does what the description asks: the plan step can propose additions and amendments to the acceptance criteria, the operator sees them in the plan review, and the claim step applies them after approval in a way that can safely be repeated, with tests at the adapter, engine and web levels. The main gap is that the engine ignores a held write, so a run whose main checkout is off base implements and verifies against the old criteria. The type check, the build and the plan-to-review journey were not run. Neither problem blocks the merge, but both should be settled.

Evidence for run 72: 4 pass, 1 fail
Failing: check 4
Run page: http://127.0.0.1:4747/p/factory/t/TASK-115?run=72

Fix round 3 (human comment), session 61234681-8bb6-46ca-9ddc-23c72fd69b4d:
Changed: Approved criteria are now committed to main and read fresh from there. All the "reverse these decisions" points are done. All of it is committed.

**Latest task on main**
- The claim step re-reads the task from the main checkout, so operator edits made since the plan are kept. It then applies the changes and commits only that task file on main's base branch, with the subject `factory: update acceptance criteria of <id>`.
- Before implement, the run branch's base sync brings the committed file into the worktree.
- Implement, verify, review and evidence already read the task from the main checkout at the start of their step.
- The commit step also runs when the edit has nothing left to change, so a replay after a crash finishes the commit.
- If the commit fails, the error is thrown. A held replay then stays queued, and a live approval only logs it.
- It commits the whole task file, so any other uncommitted operator edits to that same file go into the commit too.

**Reversed decisions**
- **Dropped removals are now visible.** Removals and amendments that don't match the task at plan time are stored as `criteriaRejected`, each with a reason. The plan review lists them under "Acceptance criteria changes", on earlier versions too, with a note that the plan's numbering may assume them.
- **Changes that no longer fit at approval** are left out of the edit, and factory comments on the task saying so.
- **A failed criteria write no longer blocks the run.** It is logged and the run continues, as for the plan text. A failed write means implement runs against the old criteria, so you may want a visible signal for that. I added none because you said not to.
- **Amendments are now in-place edits.** The plan's `criteriaChanges` has a new `amend` list (number, current text, new text). The write replaces the whole criteria list with `--acceptance-criteria`, so order is kept, amended items stay in place and additions go last. Backlog keeps the check on any item whose text is unchanged. An empty result uses `--clear-ac`.
- **Planner and review:** the planner prompt and the revision prompt cover `amend`, and the review shows an amendment as the old text struck through with the new text beside it.

I also updated the design doc, the Backlog facts note and the `plan-criteria` recipe in `plan-approval.md`.

**Verification that passed without following the plan**
I did not investigate this. I can't tell from here whether the earlier pass came from an earlier round that the evidence writer didn't see. Nothing in this round changes what the verify step checks.
Verified: `pnpm -r build`, `pnpm -r typecheck` and `pnpm -r test` all exited 0 after the changes.

- **Real Backlog CLI** (integration test): a new case adds, removes and amends in place, and an earlier check survives. After it the tree is clean, main has one commit per change with the expected subject, and replaying the same change adds no commit and leaves the list unchanged. Before writing it I confirmed with the CLI that `--acceptance-criteria` cannot be combined with `--check-ac` and that matching text keeps checks.
- **Adapter unit tests** cover the arguments, skipping stale changes, empty lists, the lock-retry re-read, held and replayed writes, the commit commands, no commit when the file is clean, and a failed commit throwing.
- **Engine tests** cover the proposal being stored with a rejected list, the task untouched until approval, in-place apply, operator edits kept with a "not applied" comment, abort, a crash replay, a failed write logged without blocking, and the send-back prompt.
- **Schema, prompt, web and daemon tests** cover the resolver, amend and rejected display, and the daemon response.

Not verified: no live scratch factoryd run, no real model run, and I did not check the commit on main end to end in the app.
Left: The live demonstration is left to the verify step, using the `no-criteria` seed and the `plan-criteria` recipe. That recipe now also checks `git log -1` for the criteria commit and the left-out list.
Evidence: /Users/josh/.factory/runs/72/evidence/round-3/build-typecheck.log: `pnpm -r build` and `pnpm -r typecheck`, exit 0
/Users/josh/.factory/runs/72/evidence/round-3/tests.log: `pnpm -r test` across all packages, including the real-CLI criteria and commit test, exit 0

Review of run 72 by opus: blocks merging
The plan step can now propose criteria changes, and factory applies and commits them on approval; live runs and tests show adding and removing work. The round 2 blocking finding is not addressed: `writeApprovedCriteria` still ignores a held write, so a run can implement against the old criteria and later tick items by stale numbers. The review stays blocking.

Fix round 4 (review), session 61234681-8bb6-46ca-9ddc-23c72fd69b4d:
Changed: The held-write finding is fixed, with one deliberate disagreement on failed writes. Both are committed.

- **Held write blocks the run.** `writeApprovedCriteria` now checks the result of `editCriteria`. If the main checkout is off its base branch and the write comes back `held`, the claim step throws `BlockRun` with a message naming the branch (`CRITERIA_BLOCK.held`). Resuming the run applies the changes once. This stops implement from running on the old criteria, and stops the replayed `check-items` from ticking the wrong numbers.
- **Held edit on an unreadable task.** A held `edit-criteria` write whose task cannot be read is now dropped on replay, the same as `merge-plan`, so the writes behind it still apply. A shared helper, `readTaskForWrite`, does the read for both.
- **Approval comment wording.** It now says "acceptance criteria proposed to add / amend / remove", since it lists the plan-time proposal. The claim step's "not applied" comment still covers what was left out.
- **Duplicate criterion text.** I documented the limit in the adapter and the design doc instead of adding a fingerprint. With two criteria of the same text, a replayed removal can match the second one.
- **Design doc.** Updated for the held-write block, the dropped unreadable-task edit and the duplicate-text limit.

**Disagreement: a failed write still does not block.** The reviewer wants a block on any failed criteria write. The human reviewer in round 3 told me to reverse exactly that ("a failed criteria write blocks the run... not asked for"), so I kept it as log only. A held write is not a failed write, and the human's instruction did not cover it. If you want failures to block as well, it is a one-line change, but it reverses the round 3 decision.

**Commits on the operator's main branch.** This is still a decision for the operator to confirm. The human asked for approved criteria to be committed to main in round 3, and that is what the commit step does.
Verified: `pnpm -r build`, `pnpm -r typecheck` and `pnpm -r test` all exited 0.

New tests:
- **Engine:** a held write blocks the run at claim with the branch in the comment. The task and criteria stay unchanged, implement does not start, and after `resumeRun` the changes apply once and the run reaches awaiting-human. The fake backlog gained a `holdEditCriteria` switch.
- **Adapter:** a held `edit-criteria` write for an unreadable task is dropped on replay, and the status write behind it still applies.
- **Existing engine tests:** the approval-comment ones were updated to the new "proposed" wording.

Not verified: no live scratch factoryd run, since that is left to the verify step.
Left: If the operator wants a failed criteria write to block the run, it is a one-line change that reverses a round 3 decision. The operator also needs to confirm that factory may commit on the main branch.
Evidence: /Users/josh/.factory/runs/72/evidence/round-4/build-typecheck.log: `pnpm -r build` and `pnpm -r typecheck`, exit 0
/Users/josh/.factory/runs/72/evidence/round-4/tests.log: `pnpm -r test` across all packages, including the new held-write tests, exit 0

Review of run 72 by opus: nothing blocks merging
The round 3 blocking finding is fixed: the claim step now blocks the run when the criteria write is held, and an engine test covers block and resume. Nothing else blocks the merge. A failed write still only logs and lets the run continue, which contradicts the approved plan. The design doc says the operator asked for this, but the repo has no record of that request, so the operator should confirm it.

Evidence for run 72: 5 pass, 1 fail
Failing: check 6
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-115?run=72

Fix round 5 (human comment), session 61234681-8bb6-46ca-9ddc-23c72fd69b4d:
Changed: A failed write of either kind now blocks the run at the claim step. Both writes now behave the same way, and the change is committed.

- **Plan text:** `writeApprovedPlan` no longer catches and logs a failed `mergePlan`. The error blocks the run, and resuming writes the plan again.
- **Criteria:** `writeApprovedCriteria` no longer catches and logs errors either, so a failed read of the task or a failed `editCriteria` blocks the run. A held criteria write still blocks it, as in round 4.
- **Docs:** the design doc and the method comments now say that both failures block and that resuming retries.

I did not change the plan text when the adapter holds the write (main checkout off its base branch). It is still replayed in order with the other held writes and does not block. You asked about failures, so say if you want held plan-text writes to block too.
Verified: `pnpm -r build`, `pnpm -r typecheck` and `pnpm -r test` all exited 0.

- **Criteria write fails:** the engine test now expects the run to be blocked at claim, with the failure message in the comment and no implement session started. After `resumeRun` the changes apply once and the run reaches awaiting-human.
- **Plan-text write fails (new test):** the run is blocked at claim, the task status is not changed, and the failure is in the blocked comment. After `resumeRun` the plan is written and the run reaches awaiting-human.
- **Engine test file:** all 321 tests in `engine.test.ts` pass, including the existing ones, so no other test relied on the old log-only behaviour.

Not verified: no live scratch factoryd run, which is left to the verify step.
Left: 
Evidence: /Users/josh/.factory/runs/72/evidence/round-5/build-typecheck.log: `pnpm -r build` and `pnpm -r typecheck`, exit 0
/Users/josh/.factory/runs/72/evidence/round-5/tests.log: `pnpm -r test` across all packages, including the two new blocking tests, exit 0

Fix round 6 (merge conflict), session 61234681-8bb6-46ca-9ddc-23c72fd69b4d:
Changed: I resolved the merge conflict in `packages/web/src/components/PlanReview.tsx` and committed the merge. Main now renders the plan texts as markdown through a `PlanText` component. This branch added the "Acceptance criteria changes" section. I kept both: the section now sits after the markdown-rendered verification plan, for the current version and for earlier versions. No other code changed.
Verified: I confirmed no conflict markers remain in the file. `pnpm -r build`, `pnpm -r typecheck` and `pnpm -r test` all exited 0 on the merged code, which includes the web tests for the criteria section and main's markdown rendering. Before the build I ran `pnpm install --frozen-lockfile`, with its output discarded, in case the merge brought in new dependencies. Not verified: no live app check.
Left: 
Evidence: /Users/josh/.factory/runs/72/evidence/round-6/build-typecheck.log: `pnpm -r build` and `pnpm -r typecheck` after the merge, exit 0
/Users/josh/.factory/runs/72/evidence/round-6/tests.log: `pnpm -r test` after the merge, exit 0

Review of run 72 by opus: nothing blocks merging
The fix addresses round 4's open findings. A failed criteria write now blocks the run at claim, as does a held one, and resuming applies the change once. Engine tests cover both cases. Nothing blocks the merge. Two yellow items remain: Haiku proposed no criteria on one of the two live no-criteria runs, and a failed plan-text write now also blocks the run, which the design doc credits to an operator request the repo does not record.

Evidence for run 72: 4 pass, 2 fail
Failing: check 3, check 5
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-115?run=72

Fix round 7 (human comment), session 61234681-8bb6-46ca-9ddc-23c72fd69b4d:
Changed: I made the plan prompt require criteria when the task has none, and committed it. This is the likely cause of the failure: the old wording only said to "propose changes" when criteria were missing, so Haiku could skip it.

- `buildPlanPrompt` appends a new `PLAN_NO_CRITERIA_INSTRUCTION` when the task has no acceptance criteria. It says the later steps cannot check the work without criteria, and that the planner must return `criteriaChanges.add` with at least one single-line, checkable criterion written from the description. A result without them is "incomplete". It also says to number them from 1 in the verification plan and mark them new.
- `PLAN_OUTPUT_INSTRUCTION` now describes `criteriaChanges` as required when the task has no criteria, and optional otherwise.
- Tasks that already have criteria get the same prompt as before. They are not pushed to propose changes.
Verified: `pnpm -r build`, `pnpm -r typecheck` and `pnpm -r test` all exited 0. A new prompt test checks that the requirement appears only for a task with no criteria. I did not run a live Haiku plan.

I cannot show that the check passes. The earlier result was 1 of 2 runs proposing criteria, and a model's behaviour is not something tests can guarantee. The stronger instruction is the fix I could make, and the verify step has to run it live to confirm. I did not add code that forces a proposal, because it would have to invent criteria without the model.
Left: The verify step needs to re-run `seed-agent-task.sh no-criteria` more than once and confirm Haiku proposes criteria each time. If it still sometimes skips them, the next step would be to have the engine re-ask the planner when a task with no criteria comes back with none. I have not built that.
Evidence: /Users/josh/.factory/runs/72/evidence/round-7/build-typecheck.log: `pnpm -r build` and `pnpm -r typecheck`, exit 0
/Users/josh/.factory/runs/72/evidence/round-7/tests.log: `pnpm -r test` across all packages, including the new prompt test, exit 0

Review of run 72 by opus: nothing blocks merging
The round 6 prompt-reliability finding is addressed: when the task has no criteria, buildPlanPrompt now adds PLAN_NO_CRITERIA_INSTRUCTION, a direct "you must return criteriaChanges.add" line, and a test checks it. That was the only open finding. Nothing blocks the merge. Some smaller items remain open: factory does not enforce the requirement when the planner skips it anyway, only one live run shows the new prompt working, and the design doc and the held-branch message items carry over from earlier rounds.

Evidence for run 72: 4 pass, 0 fail
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-115?run=72
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-11T05:11:03Z

---

executor: factory
run: 72
plan: waiting for approval

---

author: factory
created: 2026-12-11T05:26:00Z

---

executor: factory
run: 72
plan: approved by web

---

author: factory
created: 2026-12-11T05:26:02Z

---

executor: factory 87c8472-dirty
run: 72
starting: implement

---

author: factory
created: 2026-12-11T13:52:02Z

---

executor: factory
run: 72
sent back by: web
fix round: 3
comment: we need the task to always operate against the updated task. approving the new ACs should commit those changes to their canonical home (main branch), and all operations must always be working against the latest task definition, including amendments that might come from the operator on main. 

see also TASK-117 (on main branch)

verification shouldn't have passed without actually following the plan! (unless perhaps such verification happened in an earlier round that the evidence writer didn't see? )

reverse these decisions:
 Removals that do not match the task at plan time are dropped and only logged in the daemon log; the operator does not see them in the review. · Description: plan step can add/amend acceptance criteria. The agent's verification plan may number criteria as if the removal happened, and the operator gets no sign that it was dropped.
🟡 A failed criteria write blocks the run (resume re-applies it), whereas a failed plan-text write does not block. · Not asked for.
 An amendment is modelled as one removal (by number and exact text) plus one addition; there is no in-place edit. · Description: plan step can add/amend acceptance criteria. The UI shows it as a struck-through removal plus an added line; reordering is lost because additions go to the end.
 A failed criteria write blocks the run, whereas a failed plan-text write is only logged.

---

author: factory
created: 2026-12-12T05:28:47Z

---

executor: factory
run: 72
sent back by: web
fix round: 5
comment: >  A failed criteria write blocks the run, whereas a failed plan-text write is only logged.
the previous fix went the wrong direction by allowing both to continue-- **both types of write failures should block the run**

---

author: factory
created: 2026-12-12T05:33:49Z

---

executor: factory
run: 72
blocked: fix
reason: run budget of $14 is spent

---

author: factory
created: 2026-12-12T06:45:17Z

---

executor: factory
run: 72
resumed by: web
from step: fix
limits: +$10 budget

---

author: factory
created: 2026-12-13T06:56:25Z

---

executor: factory
run: 72
sent back by: web
fix round: 7
comment: 🔴 check "Prompt reliability on no-criteria task" failed 

Actual: Haiku did not propose criteria in 1 of 2 runs; the plan says to record this as a prompt failure.
Proposed fix: Make check "Prompt reliability on no-criteria task" pass, or record why it cannot.

---

author: factory
created: 2026-12-13T06:59:43Z

---

executor: factory
run: 72
blocked: verify
reason: run budget of $24 is spent

---

author: factory
created: 2026-12-13T07:00:16Z

---

executor: factory
run: 72
resumed by: web
from step: fix

---

author: factory
created: 2026-12-13T07:00:17Z

---

executor: factory
run: 72
blocked: verify
reason: run budget of $24 is spent

---

author: factory
created: 2026-12-13T07:00:23Z

---

executor: factory
run: 72
resumed by: web
from step: fix
limits: +$10 budget

---

author: factory
created: 2026-12-13T07:14:13Z

---

executor: factory
run: 72
merged: cfb5e3a23c97ccdfc9a9c12b01122e0358e9f92a
branch: main
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 72 (branch factory/TASK-115-r1) into main as commit cfb5e3a23c97ccdfc9a9c12b01122e0358e9f92a.

Round 1:
Changed: The plan step can now propose acceptance criteria changes. The plan session stays read-only and returns an optional `criteriaChanges` field: `remove` lists existing criteria by number and exact text, and `add` lists new single-line criteria. An amendment is one removal plus one addition. Factory checks the removals against the task's current criteria when the plan step ends and stores only the ones that match.

- **Prompt** (`plan.ts`): a new `PLAN_CRITERIA_INSTRUCTION` says when to propose changes and that nothing is written until approval. It also says the verification plan numbers criteria as they will be after the changes, with new ones marked.
- **Send back** (`plan.ts`, `engine.ts`): the previous proposal is shown again in the revision prompt.
- **Apply on approval** (`engine.ts`): the claim step calls the new `writeApprovedCriteria` after the plan text is written. A failure there blocks the run, and resuming the run re-applies it. The task is untouched while the plan waits, and also after a send back or an abort.
- **Backlog write** (`queue.ts`, `adapter.ts`): a new `edit-criteria` write and `adapter.editCriteria`. Inside each lock-retry attempt it re-reads the task and skips removals whose text no longer sits at that number and additions that already exist. It then makes one `backlog task edit` call with `--remove-ac` (highest number first) and `--ac`. A replay after a crash or a held write adds no duplicates and removes the wrong item never. It is held and replayed in order when the checkout is off base.
- **Task comment** (`constants.ts`): the plan-approved comment lists the criteria added and removed.
- **Daemon** (`api-routes.ts`): the plan version entries now carry `criteriaChanges`. The latest plan already did.
- **Web** (`PlanReview.tsx`, `types.ts`): the plan review has an "Acceptance criteria changes" section. Removed items are struck through with their number, added items are listed, and a muted line shows when there are none. Earlier versions show it too, and the text is rendered as text.
- **Docs and seed**: updated the factory design doc, the Backlog.md facts note (`--remove-ac` and `--ac` behaviour) and the `plan-criteria` sub-feature in `plan-approval.md`. Added a `no-criteria` variant to `seed-agent-task.sh`.

Everything is committed on the branch as 29ae05c.

Definition of Done items are not changed, as the plan scoped it.
Verified: `pnpm -r build`, `pnpm -r typecheck` and `pnpm -r test` all exited 0. The repo has no lint script, so no lint ran.

I ran the three checks before editing the docs and the seed script, and did not re-run them afterwards. Those edits touch no code; I ran `bash -n` on the seed script.

New automated tests:
- **Real Backlog CLI** (`adapter.integration.test.ts`): add to a task with no criteria, remove two at once, amend, replay with no change, and a stale removal. This confirmed that several `--remove-ac` flags in one call all use the numbers from before the edit.
- **Adapter** (`adapter.test.ts`): the arguments, skipping stale removals and existing additions, no call when empty, a re-read on each lock retry, and holding and replaying in order with other writes.
- **Engine** (`engine.test.ts`, 7 cases):
  - The proposal is stored, the task is untouched while the plan waits, and the comment lists the changes.
  - The changes are applied at claim and implement sees the new criteria.
  - An abort leaves the task alone.
  - A mismatched removal is dropped, and nothing is stored if nothing is left.
  - A claim step run again after a crash applies the changes once.
  - A failed write blocks the run, and `resumeRun` applies the changes once.
  - A send back shows the earlier proposal.
- **Schema, prompt and validation helper** (`plan.test.ts`), the web view (`PlanReview.test.tsx`) and the daemon response (`plan-detail.test.ts`).

I checked the `--remove-ac` behaviour against the installed Backlog CLI, with `backlog task edit --help` and the integration test.

I made no change to how implement, verify and review read the task. Implement and review read it fresh each step and evidence reads it fresh when it runs, and the engine test confirms implement sees the new criteria.

Not verified: the live checks in the plan. I did not run a scratch factoryd, headless Playwright, the `plan-to-review` journey, or any real model run. That means I have not checked that Haiku proposes criteria for a task without any, and the `plan-criteria` recipe is untested live. I also did not re-check the "task changed" warning and version chips live. Only the existing tests cover them, and they pass.
Left: Leave the live demonstration to the verify step:
- Use the verify-factory skill and the new `no-criteria` seed.
- Check scenarios 1 to 3 in the scratch app.
- Re-check the `plan-to-review` journey.
- If Haiku proposes nothing on `no-criteria`, record that as a prompt failure.

No background processes are running.

Round 2:
Changed: Resolved the one merge conflict, in `packages/core/src/engine/engine.test.ts`. Both sides had added an import there, so I kept `numberItems` (this task) and `storedVerifyReportSchema` (from main). I removed the conflict markers and committed the merge as 6bbd919. No other code changed.
Verified: After the merge, `pnpm -r build`, `pnpm -r typecheck` and `pnpm -r test` all exited 0. I also checked that no conflict markers remain in the file's imports.

Round 3:
Changed: Approved criteria are now committed to main and read fresh from there. All the "reverse these decisions" points are done. All of it is committed.

**Latest task on main**
- The claim step re-reads the task from the main checkout, so operator edits made since the plan are kept. It then applies the changes and commits only that task file on main's base branch, with the subject `factory: update acceptance criteria of <id>`.
- Before implement, the run branch's base sync brings the committed file into the worktree.
- Implement, verify, review and evidence already read the task from the main checkout at the start of their step.
- The commit step also runs when the edit has nothing left to change, so a replay after a crash finishes the commit.
- If the commit fails, the error is thrown. A held replay then stays queued, and a live approval only logs it.
- It commits the whole task file, so any other uncommitted operator edits to that same file go into the commit too.

**Reversed decisions**
- **Dropped removals are now visible.** Removals and amendments that don't match the task at plan time are stored as `criteriaRejected`, each with a reason. The plan review lists them under "Acceptance criteria changes", on earlier versions too, with a note that the plan's numbering may assume them.
- **Changes that no longer fit at approval** are left out of the edit, and factory comments on the task saying so.
- **A failed criteria write no longer blocks the run.** It is logged and the run continues, as for the plan text. A failed write means implement runs against the old criteria, so you may want a visible signal for that. I added none because you said not to.
- **Amendments are now in-place edits.** The plan's `criteriaChanges` has a new `amend` list (number, current text, new text). The write replaces the whole criteria list with `--acceptance-criteria`, so order is kept, amended items stay in place and additions go last. Backlog keeps the check on any item whose text is unchanged. An empty result uses `--clear-ac`.
- **Planner and review:** the planner prompt and the revision prompt cover `amend`, and the review shows an amendment as the old text struck through with the new text beside it.

I also updated the design doc, the Backlog facts note and the `plan-criteria` recipe in `plan-approval.md`.

**Verification that passed without following the plan**
I did not investigate this. I can't tell from here whether the earlier pass came from an earlier round that the evidence writer didn't see. Nothing in this round changes what the verify step checks.
Verified: `pnpm -r build`, `pnpm -r typecheck` and `pnpm -r test` all exited 0 after the changes.

- **Real Backlog CLI** (integration test): a new case adds, removes and amends in place, and an earlier check survives. After it the tree is clean, main has one commit per change with the expected subject, and replaying the same change adds no commit and leaves the list unchanged. Before writing it I confirmed with the CLI that `--acceptance-criteria` cannot be combined with `--check-ac` and that matching text keeps checks.
- **Adapter unit tests** cover the arguments, skipping stale changes, empty lists, the lock-retry re-read, held and replayed writes, the commit commands, no commit when the file is clean, and a failed commit throwing.
- **Engine tests** cover the proposal being stored with a rejected list, the task untouched until approval, in-place apply, operator edits kept with a "not applied" comment, abort, a crash replay, a failed write logged without blocking, and the send-back prompt.
- **Schema, prompt, web and daemon tests** cover the resolver, amend and rejected display, and the daemon response.

Not verified: no live scratch factoryd run, no real model run, and I did not check the commit on main end to end in the app.
Left: The live demonstration is left to the verify step, using the `no-criteria` seed and the `plan-criteria` recipe. That recipe now also checks `git log -1` for the criteria commit and the left-out list.

Round 4:
Changed: The held-write finding is fixed, with one deliberate disagreement on failed writes. Both are committed.

- **Held write blocks the run.** `writeApprovedCriteria` now checks the result of `editCriteria`. If the main checkout is off its base branch and the write comes back `held`, the claim step throws `BlockRun` with a message naming the branch (`CRITERIA_BLOCK.held`). Resuming the run applies the changes once. This stops implement from running on the old criteria, and stops the replayed `check-items` from ticking the wrong numbers.
- **Held edit on an unreadable task.** A held `edit-criteria` write whose task cannot be read is now dropped on replay, the same as `merge-plan`, so the writes behind it still apply. A shared helper, `readTaskForWrite`, does the read for both.
- **Approval comment wording.** It now says "acceptance criteria proposed to add / amend / remove", since it lists the plan-time proposal. The claim step's "not applied" comment still covers what was left out.
- **Duplicate criterion text.** I documented the limit in the adapter and the design doc instead of adding a fingerprint. With two criteria of the same text, a replayed removal can match the second one.
- **Design doc.** Updated for the held-write block, the dropped unreadable-task edit and the duplicate-text limit.

**Disagreement: a failed write still does not block.** The reviewer wants a block on any failed criteria write. The human reviewer in round 3 told me to reverse exactly that ("a failed criteria write blocks the run... not asked for"), so I kept it as log only. A held write is not a failed write, and the human's instruction did not cover it. If you want failures to block as well, it is a one-line change, but it reverses the round 3 decision.

**Commits on the operator's main branch.** This is still a decision for the operator to confirm. The human asked for approved criteria to be committed to main in round 3, and that is what the commit step does.
Verified: `pnpm -r build`, `pnpm -r typecheck` and `pnpm -r test` all exited 0.

New tests:
- **Engine:** a held write blocks the run at claim with the branch in the comment. The task and criteria stay unchanged, implement does not start, and after `resumeRun` the changes apply once and the run reaches awaiting-human. The fake backlog gained a `holdEditCriteria` switch.
- **Adapter:** a held `edit-criteria` write for an unreadable task is dropped on replay, and the status write behind it still applies.
- **Existing engine tests:** the approval-comment ones were updated to the new "proposed" wording.

Not verified: no live scratch factoryd run, since that is left to the verify step.
Left: If the operator wants a failed criteria write to block the run, it is a one-line change that reverses a round 3 decision. The operator also needs to confirm that factory may commit on the main branch.

Round 5:
Changed: A failed write of either kind now blocks the run at the claim step. Both writes now behave the same way, and the change is committed.

- **Plan text:** `writeApprovedPlan` no longer catches and logs a failed `mergePlan`. The error blocks the run, and resuming writes the plan again.
- **Criteria:** `writeApprovedCriteria` no longer catches and logs errors either, so a failed read of the task or a failed `editCriteria` blocks the run. A held criteria write still blocks it, as in round 4.
- **Docs:** the design doc and the method comments now say that both failures block and that resuming retries.

I did not change the plan text when the adapter holds the write (main checkout off its base branch). It is still replayed in order with the other held writes and does not block. You asked about failures, so say if you want held plan-text writes to block too.
Verified: `pnpm -r build`, `pnpm -r typecheck` and `pnpm -r test` all exited 0.

- **Criteria write fails:** the engine test now expects the run to be blocked at claim, with the failure message in the comment and no implement session started. After `resumeRun` the changes apply once and the run reaches awaiting-human.
- **Plan-text write fails (new test):** the run is blocked at claim, the task status is not changed, and the failure is in the blocked comment. After `resumeRun` the plan is written and the run reaches awaiting-human.
- **Engine test file:** all 321 tests in `engine.test.ts` pass, including the existing ones, so no other test relied on the old log-only behaviour.

Not verified: no live scratch factoryd run, which is left to the verify step.

Round 6:
Changed: I resolved the merge conflict in `packages/web/src/components/PlanReview.tsx` and committed the merge. Main now renders the plan texts as markdown through a `PlanText` component. This branch added the "Acceptance criteria changes" section. I kept both: the section now sits after the markdown-rendered verification plan, for the current version and for earlier versions. No other code changed.
Verified: I confirmed no conflict markers remain in the file. `pnpm -r build`, `pnpm -r typecheck` and `pnpm -r test` all exited 0 on the merged code, which includes the web tests for the criteria section and main's markdown rendering. Before the build I ran `pnpm install --frozen-lockfile`, with its output discarded, in case the merge brought in new dependencies. Not verified: no live app check.

Round 7:
Changed: I made the plan prompt require criteria when the task has none, and committed it. This is the likely cause of the failure: the old wording only said to "propose changes" when criteria were missing, so Haiku could skip it.

- `buildPlanPrompt` appends a new `PLAN_NO_CRITERIA_INSTRUCTION` when the task has no acceptance criteria. It says the later steps cannot check the work without criteria, and that the planner must return `criteriaChanges.add` with at least one single-line, checkable criterion written from the description. A result without them is "incomplete". It also says to number them from 1 in the verification plan and mark them new.
- `PLAN_OUTPUT_INSTRUCTION` now describes `criteriaChanges` as required when the task has no criteria, and optional otherwise.
- Tasks that already have criteria get the same prompt as before. They are not pushed to propose changes.
Verified: `pnpm -r build`, `pnpm -r typecheck` and `pnpm -r test` all exited 0. A new prompt test checks that the requirement appears only for a task with no criteria. I did not run a live Haiku plan.

I cannot show that the check passes. The earlier result was 1 of 2 runs proposing criteria, and a model's behaviour is not something tests can guarantee. The stronger instruction is the fix I could make, and the verify step has to run it live to confirm. I did not add code that forces a proposal, because it would have to invent criteria without the model.
Left: The verify step needs to re-run `seed-agent-task.sh no-criteria` more than once and confirm Haiku proposes criteria each time. If it still sometimes skips them, the next step would be to have the engine re-ask the planner when a task with no criteria comes back with none. I have not built that.

Review: nothing blocked merging. The round 6 prompt-reliability finding is addressed: when the task has no criteria, buildPlanPrompt now adds PLAN_NO_CRITERIA_INSTRUCTION, a direct "you must return criteriaChanges.add" line, and a test checks it. That was the only open finding. Nothing blocks the merge. Some smaller items remain open: factory does not enforce the requirement when the planner skips it anyway, only one live run shows the new prompt working, and the design doc and the held-branch message items carry over from earlier rounds.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-1-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
