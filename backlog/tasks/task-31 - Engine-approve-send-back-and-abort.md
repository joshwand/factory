---
id: TASK-31
title: 'Engine: approve, send back and abort'
status: Done
assignee:
  - '@factory'
created_date: '2026-11-28T06:41:37Z'
updated_date: '2026-12-09T15:20:16Z'
labels:
  - m3
  - engine
dependencies:
  - TASK-64
  - TASK-71.2
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 31000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The engine side of the human decision: merge and finish, rerun with the human's comment, or stop (design section 6).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Send back records the comment as a decision and starts a fix round with it
- [x] #2 Abort of a run with a live agent session stops the session, marks the run aborted and comments on the task (aborting a blocked run is TASK-58)
- [x] #3 Every decision is recorded with its time so human wait time is measurable
- [x] #4 Demonstrated end to end on a scratch repo
- [x] #5 A reply to an agent question resumes the asking session through the same path as the TASK-33 CLI command
- [x] #6 Send back on a run in awaiting-plan records the comment as a decision and reruns the plan step with it; the revised plan parks in awaiting-plan again, a plan revision does not count against review.maxFixRounds, and the task page can tell each plan version apart
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 42 verification plan

### Design decisions implemented

- `RunEngine.sendBack(runId, comment, actor)` is one entry point for both cases.
  - In `awaiting-human` with no open question: record a `send_back` decision with the comment, then `startRound(runId, "fix", {text, source: "human"})`.
  - In `awaiting-plan`: record a `send_back` decision, append a plan-revision event and put the run in `plan`. The plan step reruns as a new step row with the previous plan and the comment in its prompt, and the run parks in `awaiting-plan` again.
  - Refusals (not found, empty comment, wrong state, open question, engine stopping) change nothing.
- `abortRun` and `retryRun` also accept a run that is in flight (a live agent session), awaiting-human or queued. The run's abort signal fires, the engine waits (bounded) for the work to end, and the run moves to `aborted` with an `abort` decision and a task comment. A `merging` run is refused.
- Plan versions: version N is the Nth finished plan step. The run detail API reports `plan.version` and `plan.versions`, and the plan view shows the version and the earlier versions' comments.
- Human wait time: every decision stores `at`, and the run detail reports `waitedMs` per decision.
- HTTP: `POST /api/runs/:id/send-back` with `{text, actor?}`, wired in factoryd. No send-back box in the web app (TASK-20 owns it).

### Acceptance criteria

1. Send back records the comment and starts a fix round: engine test asserts the decision row, round + 1, fix input with `source: human` and the comment, the implement session resumed, a task comment, and no use of `maxFixRounds`.
2. Live abort: engine test with a runner that blocks until its signal fires. It checks the signal reached the session, the step is `interrupted`, the run is `aborted`, the decision and task comment exist and no later step starts. It also covers merging refused, awaiting-human and queued abort, and retry of a live run.
3. Decision times: tests that each decision kind has `at`, plus `humanWaitMs` unit tests and an API check of `waitedMs`.
4. End to end on a scratch repo: the daemon test with a real factoryd, real scratch git repo and real backlog drives plan send back, plan approval, review send back, approve and merge. A live scratch factoryd demonstration is left to the verify step.
5. Reply path: daemon test where the agent asks through the real `ask_operator` tool, a reply through the HTTP route and a reply through `runReplyCommand`, a spy proving both call `RunEngine.reply`, and the asking session resumed each time.
6. Plan send back: engine test for the decision, the plan prompt carrying the comment, parking in `awaiting-plan` again, no claim and round 1. API detail with version 2 and the version history. Web `PlanView` test for the version and earlier versions.

### Definition of done

1. Read `systemArchitecture.md` and `repoStructure.md` and update them (done).
2. Update the design doc: section 5 live abort, section 6 plan send back, fix-step source `human`, section 9 actions (done).
3. Narrow tests first, then `pnpm -r test` once at the end, with the summary line in the notes.

### Edge cases covered

- Empty or whitespace comment, unknown run, and a run in `blocked`, `done`, `merging` or `queued` for send back.
- Send back while an agent question is open (refused).
- Send back twice in a row (the second is refused because the first moved the run into a fix round).
- A plan revision that asks a question, and the reply resuming only that revision.
- A restart in the middle of a plan revision resuming the revision.
- An abort when the runner ignores the signal (bounded wait, logged).
- Comment write failure (logged, send back still happens).
- Engine stopping.

### Regression checks

- Existing engine tests for approvePlan, resume, abort of blocked, retry, reply, fix rounds and concurrency; daemon route tests; web TaskPage and PlanReview tests; typecheck of all packages.

### Changes from the plan as saved

- The existing abort tests that expected awaiting-human, implement and queued runs to be refused were updated to the new behaviour. Refusals are now merging, aborted and done runs.
- The `abortWaitMs` engine option and the `LIVE_ABORT_RUN_STATES` constant were added.
- No lint script exists in the repo, so no lint log.
- One daemon test that approves a plan by moving the task by hand failed once in a full run on a backlog lock race. It passes when run alone and in the final `pnpm -r test`.

<!-- factory:end run 42 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-03: Approve (old criteria 1 and 6: merge, task done, final summary, worktree removal, checking passed criteria) moved to TASK-64 so it does not wait for TASK-30. This task keeps send back, abort of a live session, decision timing and replies. TASK-30 still adds the sync and rerun at approve time on top of TASK-64's merge.

2026-12-03: plan revision added per decision-1 (plan step and plan approval, TASK-71 and its subtasks). Needs TASK-71.2 for the plan-approval state.

Session 3d9e70a6-5522-446b-a813-a47b92887c1b:
Changed: Engine (packages/core):
- `RunEngine.sendBack(runId, comment, actor)` handles both waits.
  - A run in `awaiting-human` with no open question gets a `send_back` decision carrying the trimmed comment and its time. A human fix round then starts through `startRound` with source `human`, which does not count against `maxFixRounds`.
  - A run in `awaiting-plan` gets a `send_back` decision and a `run.planRevision` event. The plan step reruns as a new step row with the previous version and the comment in its prompt, and the run parks in `awaiting-plan` again (round stays 1, no claim).
  - Refusals throw `SendBackError` (not-found, empty-comment, not-sendable, open-question, stopping) and change nothing.
- `abortRun` and `retryRun` now accept in-flight, queued and awaiting-human runs as well as blocked ones.
  - For a run the engine is processing, the run's abort signal fires and the engine waits up to `ABORT_WAIT_MS` for the work to end.
  - The run then moves to `aborted` in one transaction with the `abort` decision. The task comment says `session stopped in state: ...`.
  - A `merging`, done or already aborted run is refused. Retry is still refused for `awaiting-plan`.
- Plan versions: version N is the Nth finished plan step (`planVersions`). `buildPlanPrompt` takes an optional `PlanRevision`.
- `humanWaitMs` (new `engine/human-wait.ts`) gives how long the run waited for the human before each decision.

HTTP, daemon and web:
- New `POST /api/runs/:id/send-back` with `{text, actor?}`, wired in factoryd.
- Run detail now returns `decisions[].waitedMs`, `plan.version` and `plan.versions`.
- The plan view shows the version, the comment that asked for it and the earlier versions. The decision list shows the wait.
- There is no send-back comment box in the web app; that is TASK-20.

Docs: `systemArchitecture.md`, `repoStructure.md` and `factory-design.md` (sections 5, 6 and 9, plus the fix-step note) are updated. Details are in `docs-update.md`.
Verified: Evidence logs are saved in the evidence folder.
- Typecheck passed across core, daemon and web.
- Final `pnpm -r test` passed in all three packages:
  - web: `Test Files 17 passed (17)`, `Tests 274 passed (274)`
  - core: `Test Files 38 passed | 1 skipped (39)`, `Tests 783 passed | 3 skipped (786)`
  - daemon: `Test Files 26 passed (26)`, `Tests 262 passed (262)`
- AC1 (send back starts a fix round): engine tests check the decision row and comment, round 2, the fix prompt containing the comment, resume of the implement session, and that a human round does not use up an automatic round.
- AC2 (live abort): engine tests with a runner that hangs until its signal fires check that:
  - the session sees the signal and the step ends `interrupted`;
  - the run is `aborted`, with the `abort` decision and the task comment written;
  - nothing starts afterwards;
  - retry queues a fresh run;
  - an abort still goes through when the work ignores the signal for longer than `abortWaitMs`;
  - aborting a `merging` run is refused.
- AC3 (decision times): every decision kind carries an `at` time, and `humanWaitMs` has its own unit tests. The end-to-end test checks `waitedMs` in the API.
- AC4 (end to end on a scratch repo): `engine-host.test.ts` runs a real factoryd against a scratch git repo with a real backlog and a scripted runner.
  - Plan send back gives version 2 with its comment.
  - Plan approval, then a review send back gives fix round 2 that resumes the implement session.
  - Approve merges, and `feature.txt` and `fix-1.txt` are on main.
  - A live abort over HTTP stops the session and marks the run aborted.
  - Bad send-back requests return the expected 400, 404 and 409.
- AC5 (reply path): in the same file the agent asks a question through the real `ask_operator` MCP tool. A reply through the HTTP route and a reply through `runReplyCommand` (the `factory reply` code) each called `RunEngine.reply` once, checked with a spy. Each resumed session `sess-fake` with the reply text in its prompt.
- AC6 (plan send back): engine and end-to-end tests check the decision, the plan prompt, parking in `awaiting-plan` again, round 1, no claim, and the third version after a second send back. They also cover a question during a revision and a restart in the middle of one. Web tests check the version line and the earlier versions.
- One run of the full daemon suite had `engine-host.test.ts` fail on a backlog lock race ("TASK-1 is being modified by another process") in the existing test for approving a plan by moving the task by hand. Rerun alone it passed 9 of 9, and the final `pnpm -r test` passed.
- No lint script exists in the repo, so no lint log.
Left: - Nothing is required by the acceptance criteria.
- A live scratch factoryd and web app demonstration is left to the verify step. The end-to-end tests above already use a real factoryd, scratch repo and real backlog, but with a scripted runner.
- Not built, because it belongs to TASK-20: the send-back comment box and button in the web app, and web Abort for runs other than blocked or awaiting-plan.
- Design rule 3 is not done: after a human edits the worktree directly, send back should rerun verify and review first.
- Existing issue I did not change: `RunEngine.blockedStepRole` takes the oldest `run.blocked` event, because the store lists events newest first and it reads `.at(-1)`. A run blocked twice would resume from the first block's step. My new code uses `latestRunEvent`. I corrected the doc comment on `runEvents` to say newest first.
Evidence: /Users/josh/.factory/runs/42/evidence/verification-plan.md: the plan saved before any code was edited.
/Users/josh/.factory/runs/42/evidence/typecheck.log: `pnpm -r typecheck` output for core, daemon and web, all passing.
/Users/josh/.factory/runs/42/evidence/core-tests-narrow.log: core engine tests (engine.test.ts, abort.test.ts, human-wait.test.ts), 3 files and 269 tests passing.
/Users/josh/.factory/runs/42/evidence/daemon-tests-narrow.log: daemon `engine-host.test.ts` (including the end-to-end scratch-repo tests) and `send-back-routes.test.ts`, 22 tests passing.
/Users/josh/.factory/runs/42/evidence/web-tests-narrow.log: web `PlanReview.test.tsx` and `TaskParts.test.tsx`, 59 tests passing.
/Users/josh/.factory/runs/42/evidence/pnpm-r-test.log: the final full `pnpm -r test` run. Totals are in the verified section.
/Users/josh/.factory/runs/42/evidence/docs-update.md: which memory and design files were updated.
Plan file: saved before the first commit

Review of run 42 by opus: nothing blocks merging
All six acceptance criteria and the three definition-of-done items are met, and the diff breaks no project rule. Non-blocking: retry is allowed for unclaimed in-flight runs but refused for awaiting-plan, and an abort that times out can be overwritten if the session ignores the signal. Also, the live-abort comment says "session stopped" for queued or waiting runs that had no session, and the two flaky tests were never checked against the base commit.

Evidence for run 42: 14 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-31?run=42
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: @claude
created: 2026-12-02T07:45:50Z

---

Found while unsticking TASK-54 on 2026-12-02: a blocked run has no exit, so abort here needs to cover blocked runs as well as runs awaiting review.

- `Store.getOpenRun` (packages/core/src/store/store.ts) counts every run that is not `done` or `aborted` as open, `blocked` included.
- `decideTrigger` (packages/core/src/watcher/trigger.ts) returns "none" when the task has an open run, before it looks at `entered`. So moving a task out of ready and back in never retries it after a blocked run. The doc comment on `decideTrigger` says a task still in ready after a blocked run is "left alone", which suggests re-entering ready was meant to restart it.
- Today the only run action is reply, and it accepts only `awaiting-human` runs. Nothing in the CLI, API or web app can move a run out of `blocked`. I cleared TASK-54's run 8 by setting it to `aborted` directly in state.db.
- Run 8 blocked at claim with "project ... is not available (disabled or invalid config)". The daemon was running cd28ce9 when the TASK-15 merge changed factory.yml's `verify` to a map. A block like that is temporary, so it may be worth retrying automatically once the config loads again.
- When the engine blocks before claim it has no project context, so it posts no comment and the task shows no reason for the block.

To decide: should re-entering ready abort a blocked run and queue a new one, or should abort be the only way out?

---

author: factory
created: 2026-12-09T14:51:43Z

---

executor: factory 902bef6-dirty
run: 42
starting: worktree

---

author: factory
created: 2026-12-09T15:20:16Z

---

executor: factory
run: 42
merged: e273406b6ee509c0d32cad30eea6c2cdac44c1c2
branch: main
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 42 (branch factory/TASK-31-r1) into main as commit e273406b6ee509c0d32cad30eea6c2cdac44c1c2.

Changed: Engine (packages/core):
- `RunEngine.sendBack(runId, comment, actor)` handles both waits.
  - A run in `awaiting-human` with no open question gets a `send_back` decision carrying the trimmed comment and its time. A human fix round then starts through `startRound` with source `human`, which does not count against `maxFixRounds`.
  - A run in `awaiting-plan` gets a `send_back` decision and a `run.planRevision` event. The plan step reruns as a new step row with the previous version and the comment in its prompt, and the run parks in `awaiting-plan` again (round stays 1, no claim).
  - Refusals throw `SendBackError` (not-found, empty-comment, not-sendable, open-question, stopping) and change nothing.
- `abortRun` and `retryRun` now accept in-flight, queued and awaiting-human runs as well as blocked ones.
  - For a run the engine is processing, the run's abort signal fires and the engine waits up to `ABORT_WAIT_MS` for the work to end.
  - The run then moves to `aborted` in one transaction with the `abort` decision. The task comment says `session stopped in state: ...`.
  - A `merging`, done or already aborted run is refused. Retry is still refused for `awaiting-plan`.
- Plan versions: version N is the Nth finished plan step (`planVersions`). `buildPlanPrompt` takes an optional `PlanRevision`.
- `humanWaitMs` (new `engine/human-wait.ts`) gives how long the run waited for the human before each decision.

HTTP, daemon and web:
- New `POST /api/runs/:id/send-back` with `{text, actor?}`, wired in factoryd.
- Run detail now returns `decisions[].waitedMs`, `plan.version` and `plan.versions`.
- The plan view shows the version, the comment that asked for it and the earlier versions. The decision list shows the wait.
- There is no send-back comment box in the web app; that is TASK-20.

Docs: `systemArchitecture.md`, `repoStructure.md` and `factory-design.md` (sections 5, 6 and 9, plus the fix-step note) are updated. Details are in `docs-update.md`.
Verified: Evidence logs are saved in the evidence folder.
- Typecheck passed across core, daemon and web.
- Final `pnpm -r test` passed in all three packages:
  - web: `Test Files 17 passed (17)`, `Tests 274 passed (274)`
  - core: `Test Files 38 passed | 1 skipped (39)`, `Tests 783 passed | 3 skipped (786)`
  - daemon: `Test Files 26 passed (26)`, `Tests 262 passed (262)`
- AC1 (send back starts a fix round): engine tests check the decision row and comment, round 2, the fix prompt containing the comment, resume of the implement session, and that a human round does not use up an automatic round.
- AC2 (live abort): engine tests with a runner that hangs until its signal fires check that:
  - the session sees the signal and the step ends `interrupted`;
  - the run is `aborted`, with the `abort` decision and the task comment written;
  - nothing starts afterwards;
  - retry queues a fresh run;
  - an abort still goes through when the work ignores the signal for longer than `abortWaitMs`;
  - aborting a `merging` run is refused.
- AC3 (decision times): every decision kind carries an `at` time, and `humanWaitMs` has its own unit tests. The end-to-end test checks `waitedMs` in the API.
- AC4 (end to end on a scratch repo): `engine-host.test.ts` runs a real factoryd against a scratch git repo with a real backlog and a scripted runner.
  - Plan send back gives version 2 with its comment.
  - Plan approval, then a review send back gives fix round 2 that resumes the implement session.
  - Approve merges, and `feature.txt` and `fix-1.txt` are on main.
  - A live abort over HTTP stops the session and marks the run aborted.
  - Bad send-back requests return the expected 400, 404 and 409.
- AC5 (reply path): in the same file the agent asks a question through the real `ask_operator` MCP tool. A reply through the HTTP route and a reply through `runReplyCommand` (the `factory reply` code) each called `RunEngine.reply` once, checked with a spy. Each resumed session `sess-fake` with the reply text in its prompt.
- AC6 (plan send back): engine and end-to-end tests check the decision, the plan prompt, parking in `awaiting-plan` again, round 1, no claim, and the third version after a second send back. They also cover a question during a revision and a restart in the middle of one. Web tests check the version line and the earlier versions.
- One run of the full daemon suite had `engine-host.test.ts` fail on a backlog lock race ("TASK-1 is being modified by another process") in the existing test for approving a plan by moving the task by hand. Rerun alone it passed 9 of 9, and the final `pnpm -r test` passed.
- No lint script exists in the repo, so no lint log.
Left: - Nothing is required by the acceptance criteria.
- A live scratch factoryd and web app demonstration is left to the verify step. The end-to-end tests above already use a real factoryd, scratch repo and real backlog, but with a scripted runner.
- Not built, because it belongs to TASK-20: the send-back comment box and button in the web app, and web Abort for runs other than blocked or awaiting-plan.
- Design rule 3 is not done: after a human edits the worktree directly, send back should rerun verify and review first.
- Existing issue I did not change: `RunEngine.blockedStepRole` takes the oldest `run.blocked` event, because the store lists events newest first and it reads `.at(-1)`. A run blocked twice would resume from the first block's step. My new code uses `latestRunEvent`. I corrected the doc comment on `runEvents` to say newest first.

Review: nothing blocked merging. All six acceptance criteria and the three definition-of-done items are met, and the diff breaks no project rule. Non-blocking: retry is allowed for unclaimed in-flight runs but refused for awaiting-plan, and an abort that times out can be overwritten if the session ignores the signal. Also, the live-abort comment says "session stopped" for queued or waiting runs that had no session, and the two flaky tests were never checked against the base commit.
<!-- SECTION:FINAL_SUMMARY:END -->
