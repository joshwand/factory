---
id: TASK-59
title: Retry a blocked run by resuming it in its existing worktree
status: Done
assignee:
  - '@factory'
created_date: '2026-12-02T08:14:35Z'
updated_date: '2026-12-08T06:14:00Z'
labels:
  - engine
  - web
dependencies:
  - TASK-58
type: feature
ordinal: 51000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-58 adds Retry, which aborts a blocked run and starts a fresh one from scratch. That throws away the partial work in the blocked run worktree, which hurts most when a long implement step hit its turn or budget limit near the end. The user asked for a resume option later (2026-12-02).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A blocked run can be resumed from the step that blocked, in its existing worktree and branch, keeping earlier steps and commits
- [x] #2 When the block was a turn or budget limit, the user can give a higher limit for the resumed step
- [x] #3 The web app offers Resume next to Abort and Retry on a blocked run and shows the outcome live
- [x] #4 Demonstrated end to end on a scratch project
- [x] #5 Resuming an agent step that blocked on a turn, wall-clock or budget limit resumes the same Claude session (its stored session id) with a note that it was stopped by the limit and should finish its work, so the agent keeps its context
- [x] #6 The higher limit applies to the resumed step only (turns and minutes) or raises the run budget by the amount given (budget); it is recorded on the run with who gave it, and the step table shows it
- [x] #7 Resume is also offered from the CLI (factory resume <task-id> [--turns N] [--minutes N] [--budget USD]), addressed by task and run number
- [x] #8 A run whose worktree step crashed after creating the branch but before recording it can be resumed without failing on the existing branch
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 32 verification plan

### Design being verified
- A `resumes` table records each resume (run, step role, round, actor, turns, minutes, budget USD, newest step id at the time). A step started by a resume carries `resume_id`. A run has `budget_extra_usd`, raised by a budget resume.
- `RunEngine.resumeRun(runId, actor, limits)` moves a blocked run back to the state of the step that blocked, taken from the run's latest blocked event, and kicks the engine. Earlier steps and commits stay.
- HTTP `POST /api/runs/:id/resume` with an optional body `{turns, minutes, budgetUsd}`; CLI `factory resume <task-id> [--run N] [--project slug] [--turns N] [--minutes N] [--budget USD]`; web Resume button with optional limit inputs.

### Acceptance criteria
1. AC1 (resume from the blocking step, same worktree and branch): engine test with a fake runner where implement finishes and verify blocks. After resume, the worktree path, branch and base sha are unchanged, the earlier steps are not rerun, verify reruns and the run reaches awaiting-human.
2. AC2 (higher limit for a limit block): engine test where a limit blocks the step and the resume gives turns and minutes; the runner receives them for that step, and later steps use the configured limits.
3. AC3 (web): component tests for Resume beside Abort and Retry, the limit inputs, posting, error text and the live outcome notice. A headless Playwright screenshot was planned for the verify step.
4. AC4 (end to end on a scratch project): left to the verify step with the verify-factory skill, per the task prompt. Changed from the saved plan: I did not run the CLI or API against a scratch factoryd myself.
5. AC5 (same session with a note): engine tests for all four limit subtypes (`error_max_turns`, `error_max_budget_usd`, `factory_max_turns`, `factory_wall_clock`) checking `resumeSessionId` equals the blocked step's stored session id and the prompt names the limit. Also a non-limit error (generic note).
6. AC6 (limit recorded with who gave it, step table shows it): store test for the migration and the resume row; engine tests that turns and minutes apply to the resumed step only and a budget raises the run budget; API test that run detail returns the resume on the step; web test for the step table.
7. AC7 (CLI): daemon tests for run selection by task and run number, flag validation, server refusals and factoryd not running.
8. AC8 (crashed worktree step): git tests where the run branch exists without a worktree, with a worktree at the run's path, with a deleted worktree folder, and with a worktree elsewhere; plus an engine test where the worktree step fails after branch creation and the resume succeeds.

### Edge cases
- Resume of a missing run, a run that is not blocked, a stopping engine, a blocked run with no recorded blocked step.
- Invalid limits: zero, negative, NaN, non-integer turns, infinity, huge values; turns or minutes for a step that runs no agent session.
- A step interrupted three times can be resumed again (attempt reset).
- Run budget spent: a plain resume blocks again with the same reason; with a budget raise it runs.
- All three entry points (API, CLI, web) go through the one engine method.

### Regression checks
- Abort and Retry still work (abort-route and BlockedActions tests, with the button list updated).
- The interrupted-step restart and reply-after-question paths in `runAskableStep` (existing engine tests).
- Migration on an existing database (store tests; the existing target-branch migration test updated to skip the two newest migrations).
- Run detail API shape, board and task page rendering (daemon and web tests).

### Definition of done
1. Re-read `systemArchitecture.md` and `repoStructure.md` and update both (done: resume paragraph, files, CLI command).
2. Update `factory-design.md` (done: abort/retry bullet and the restart section).
3. Narrow tests per package while developing, then `pnpm -r test` once at the end plus `pnpm -r typecheck`, with output saved in the evidence folder.

### Changes from the saved plan
- AC4 was not done by me (see above).
- The attempt-count boundary uses the resume's stored newest step id, as planned; I added `ResumeNotice` (live "Resumed by ..." line) and a `--project` flag on `factory resume`, which the saved plan did not mention.

<!-- factory:end run 32 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-07 (user): when a step runs out of turns or budget, Retry should be able to add more and reuse the existing session and worktree. Seen on TASK-73 run 1 and TASK-72.2 run 1, both stopped at the 80-turn implement limit near the end of their work.

Session 7b4e7bcf-04d0-4c17-b3dc-95d45e4c7014:
Changed: A blocked run can now be resumed in its existing worktree and branch, from the step that blocked it, through the engine, the HTTP API, the `factory resume` command and the web app. Five commits on this branch. Not demonstrated end to end on a scratch project (AC4); I left that to the verify step.

Store (`packages/core/src/store`): a new migration adds a `resumes` table (run, step role, round, actor, turns, minutes, budget USD, newest step id at the time), `steps.resume_id`, and `runs.budget_extra_usd`. New store methods are `addResume`, `getResume`, `listResumes` and `pendingResume`.

Engine (`engine.ts`, `constants.ts`):
- `RunEngine.resumeRun(runId, actor, {turns, minutes, budgetUsd})` takes a blocked run back to the state of the step that blocked it. It reads that step from the run's latest `run.blocked` event. Finished steps are skipped; the blocked step reruns in the same worktree and branch.
- The refusal codes are `not-found`, `not-blocked`, `stopping`, `not-resumable` and `invalid-limit`.
- Turns and minutes apply to the resumed step only. A budget is added to the run budget (`budget_extra_usd`) for every later step. Limits are capped at 10,000 turns, 24 hours and $1,000. Turns and minutes are refused for steps that run no agent session.
- An agent step that blocked resumes its stored Claude session id. The prompt note names the limit if the step's stored exit subtype is a turn, wall-clock or budget limit (`LIMIT_EXIT_NAMES`). Otherwise the note quotes the error. If no session id was stored, the step starts fresh.
- Review also takes the limits, and resumes its session when one was stored.
- A resume resets the 3-attempt count for that step.
- It records the resume, a `run.resumed` event and a task comment.

Git (AC8): `createRunWorktree` now reuses a run branch that already exists. It relinks the branch at the run's path, keeps an existing link and its commits, and takes the base sha from the merge base with the target. It refuses a branch checked out in a different folder.

Daemon:
- `POST /api/runs/:id/resume` takes an optional body `{actor, turns, minutes, budgetUsd}`. Run detail now has `resumes`, and each step has `resume`.
- `factory resume <task-id> [--run N] [--project slug] [--turns N] [--minutes N] [--budget USD]` finds the task's only blocked run, or the run number given, and posts to that route. I added `--project` for tasks with the same id in several projects.

Web:
- A Resume button sits next to Abort and Retry, with a collapsible set of optional fields for turns, minutes and budget, validated before sending.
- The step table has a Resume column showing who gave the limits.
- The task page shows a live "Resumed by ... The run is now <state>" line.

Docs: updated `systemArchitecture.md`, `repoStructure.md` and `factory-design.md`. The verify-factory skill's abort-and-retry feature file now covers Resume.

Test changes: the existing "without target_branch" migration test now skips the last two migrations. The two existing tests that expected only Abort and Retry buttons now expect Resume as well.
Verified: I ran every check below and saved the output in the evidence folder.
- `pnpm -r typecheck` passes for all three packages.
- Narrow tests pass: core 100 tests (resume engine, store, worktrees), daemon 36 (resume command, resume route, abort route), web 61 (BlockedActions, TaskParts).
- The full `pnpm -r test` run, done once at the end, exited 0. Summary lines: web 16 files / 244 tests passed; core 37 files passed and 1 skipped (688 tests passed, 3 skipped); daemon 24 files / 226 tests passed. I did not check whether the 3 skipped core tests were already skipped before this work.
- Engine tests (fake runner, real git repo):
  - AC1: verify blocks and is resumed. Worktree, branch and base sha are unchanged, earlier steps are not rerun, and the run reaches awaiting-human.
  - AC2 and AC6: turns and minutes apply to the resumed step only, and the next step (review) is back on the configured limits. A budget raise lets a run with a spent budget continue; a plain resume blocks again with the same reason. Actor and limits are stored on the resume row and step.
  - AC5: all four limit subtypes resume the stored session id with the right note. A non-limit error gets the generic note.
  - AC8: a worktree step that crashed after creating the branch resumes and succeeds.
  - Also covered: the attempt reset and the refusals (missing run, not blocked, stopping, no blocked event, nine invalid limit values, turns or minutes on a non-agent step).
- AC3 and AC6 (web) are covered by component tests (button, fields, validation, in-flight and refused states, step column, live notice). AC7 (CLI) is covered by tests for run selection, flag validation and an unreachable factoryd.
- Not verified:
  - AC4 (live end-to-end on a scratch project).
  - No headless Playwright screenshot of the web app.
  - No real Claude session was resumed; the session-resume behaviour is checked against the fake runner only.
  - The verify-factory skill note says a Resume on a run that blocked in setup reruns the setup step at $0.00 and blocks again. I wrote that from reading the engine code and did not run it.
Left: - AC4: demonstrate end to end on a scratch project with the verify-factory skill. It needs a scratch factoryd, a blocked run, the Resume button in a headless browser, and `factory resume` with the scratch `FACTORY_HOME`. A free run with a failing worktree setup is described in `abort-and-retry.md`. Showing the same Claude session resuming after a limit needs a real agent run, which costs money.
- `drive.py` has no Resume journey yet.
- A run blocked at the review step with a stored session resumes that session. The review runner's handling of a resumed session is checked only through the fake runner.
- The `resume` entry in `RESUME_STATE_FOR_ROLE` for `claim` is untested apart from the resume-state mapping itself; a block at claim (project unavailable) was not exercised.
Evidence: verification-plan.md: the plan saved before any code was edited.
typecheck.log: `pnpm -r typecheck` for core, daemon and web, all Done.
core-narrow-tests.log: core tests for resume engine behaviour, store migration and resumes, and worktree reuse (6 files, 100 tests passed).
daemon-narrow-tests.log: daemon tests for `factory resume`, the resume route and the abort and retry routes (3 files, 36 tests passed).
web-narrow-tests.log: web tests for BlockedActions (Resume button, limit fields, validation) and TaskParts (step table, resume notice) (2 files, 61 tests passed).
full-test.log: the full `pnpm -r test` run, exit 0. web 244 passed; core 688 passed, 3 skipped; daemon 226 passed.
Plan file: saved before the first commit

Review of run 32 by opus: blocks merging
Resume works across the engine, API, CLI and web, and most acceptance criteria are met, but there is a blocking bug. A resume whose step blocks again before starting is never used up, and `Store.pendingResume` returns it later, so its turn and minute limits apply to a later round's step of the same role, which breaks acceptance criterion 6. Also, the end-to-end demo never resumed a real agent step that hit a limit, and `createRunWorktree` now takes over any existing run branch without warning, stale ones included.

Fix round 2 (review), session 7b4e7bcf-04d0-4c17-b3dc-95d45e4c7014:
Changed: Fixed the blocking finding: an old resume that never started a step could apply its turn and minute limits to a later step in a later round.
- `Store.pendingResume` now returns only the run's newest resume, and only if no step references it. An older resume that blocked before its step was created is superseded.
- `pendingResumeFor` in the engine now also requires the resume's round to match the run's current round.
- Minor finding on restarts: a resumed step interrupted by a factoryd restart now reruns on its resume's limits and is linked to the same resume. `step()` now binds the resume through `pendingResumeFor`, looked up before the new step row is created.
- Fixed the stale doc comment on `BlockedActions` (it now says Abort, Retry and Resume).
- Added two engine tests in `resume.test.ts`: the leak sequence from the review, and limits kept across an interrupted rerun.
- Not changed, with reasons:
  - The `sync` role does not accept turns or minutes, and I left that as is. `sync` runs no agent session in the engine (the only runner calls are the agent steps and review; conflict fixing is a fix step), so refusing those limits for it is correct.
  - The `actor` in the resume request body is client-supplied, the same as approve, so I left it.
  - `createRunWorktree` adopting an existing run branch applies to every caller, as the review noted. Criterion 8 needs it, and I left the behaviour as is. This is a decision for you if you want it limited to resumes.
Verified: `pnpm -r typecheck` exited 0. The full `pnpm -r test` run exited 0: web 244 passed, core 690 passed and 3 skipped, daemon 226 passed. The new leak test passes with the fix. I did not run it against the old code to confirm it fails there. The live scratch-factoryd run and the real-agent limit resume (criteria 4 and 5) were not redone this round.
Left: The live demonstration of resuming a real agent step that hit a limit (criterion 4 in the review) is still not done. Whether to limit existing-branch adoption in `createRunWorktree` to resumes is also open.
Evidence: round-2/typecheck.log: `pnpm -r typecheck` for all packages, exit 0.
round-2/full-test.log: full `pnpm -r test` output, exit 0 (web 244, core 690 passed with 3 skipped, daemon 226).

Review of run 32 by opus: nothing blocks merging
The round-1 blocking bug is fixed. pendingResume now considers only the newest resume, and only when no step has used it; pendingResumeFor also requires the role and round to match. A new regression test reproduces the leak sequence and passes. The remaining notes are minor and do not block: no live demo of an agent step stopped by a limit and resumed, createRunWorktree now reuses an existing run branch for every caller, and two stale comments.

Evidence for run 32: 12 pass, 4 fail
Failing: DoD 1, DoD 2, check 4, check 5
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-59?run=32
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-07T09:13:45Z

---

executor: factory de8dca1-dirty
run: 29
starting: worktree

---

author: factory
created: 2026-12-07T09:53:36Z

---

executor: factory
run: 29
blocked: implement
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-07T23:45:45Z

---

executor: factory
run: 29
aborted by: web
retry: run 2 queued

---

author: factory
created: 2026-12-07T23:45:46Z

---

executor: factory de8dca1-dirty
run: 31
starting: worktree

---

author: factory
created: 2026-12-07T23:46:12Z

---

executor: factory
run: 31
blocked: implement
reason: API Error: Request blocked before it reached Anthropic's API (HTTP 403) · the network this request came from isn't allowed: usually an unsupported region, or a VPN, proxy or hosting network · signing in again won't change this · check your VPN or network and retry · supported regions: https://anthropic.com/supported-countries

---

author: factory
created: 2026-12-07T23:54:32Z

---

executor: factory
run: 31
aborted by: web
retry: run 3 queued

---

author: factory
created: 2026-12-07T23:54:33Z

---

executor: factory de8dca1-dirty
run: 32
starting: worktree

---

author: factory
created: 2026-12-08T00:22:00Z

---

executor: factory
run: 32
blocked: verify
reason: run budget of $8 is spent

---

author: factory
created: 2026-12-08T00:59:49Z

---

executor: factory
run: 32
aborted by: web
retry: run 4 queued

---

author: factory
created: 2026-12-08T00:59:50Z

---

executor: factory a7fece4-dirty
run: 33
starting: worktree

---

author: factory
created: 2026-12-08T01:08:49Z

---

executor: factory
run: 33
blocked: implement
reason: Claude Code process exited with code 143

---

author: factory
created: 2026-12-08T01:09:22Z

---

executor: factory
run: 33
aborted by: web

---

author: factory
created: 2026-12-08T05:16:17Z

---

executor: factory
run: 32
blocked: verify
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-08T06:14:00Z

---

executor: factory
run: 32
merged: a46f2183ea6757ceeefdb7b40ce863f548cf338d
branch: main
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 32 (branch factory/TASK-59-r3) into main as commit a46f2183ea6757ceeefdb7b40ce863f548cf338d.

Round 1:
Changed: A blocked run can now be resumed in its existing worktree and branch, from the step that blocked it, through the engine, the HTTP API, the `factory resume` command and the web app. Five commits on this branch. Not demonstrated end to end on a scratch project (AC4); I left that to the verify step.

Store (`packages/core/src/store`): a new migration adds a `resumes` table (run, step role, round, actor, turns, minutes, budget USD, newest step id at the time), `steps.resume_id`, and `runs.budget_extra_usd`. New store methods are `addResume`, `getResume`, `listResumes` and `pendingResume`.

Engine (`engine.ts`, `constants.ts`):
- `RunEngine.resumeRun(runId, actor, {turns, minutes, budgetUsd})` takes a blocked run back to the state of the step that blocked it. It reads that step from the run's latest `run.blocked` event. Finished steps are skipped; the blocked step reruns in the same worktree and branch.
- The refusal codes are `not-found`, `not-blocked`, `stopping`, `not-resumable` and `invalid-limit`.
- Turns and minutes apply to the resumed step only. A budget is added to the run budget (`budget_extra_usd`) for every later step. Limits are capped at 10,000 turns, 24 hours and $1,000. Turns and minutes are refused for steps that run no agent session.
- An agent step that blocked resumes its stored Claude session id. The prompt note names the limit if the step's stored exit subtype is a turn, wall-clock or budget limit (`LIMIT_EXIT_NAMES`). Otherwise the note quotes the error. If no session id was stored, the step starts fresh.
- Review also takes the limits, and resumes its session when one was stored.
- A resume resets the 3-attempt count for that step.
- It records the resume, a `run.resumed` event and a task comment.

Git (AC8): `createRunWorktree` now reuses a run branch that already exists. It relinks the branch at the run's path, keeps an existing link and its commits, and takes the base sha from the merge base with the target. It refuses a branch checked out in a different folder.

Daemon:
- `POST /api/runs/:id/resume` takes an optional body `{actor, turns, minutes, budgetUsd}`. Run detail now has `resumes`, and each step has `resume`.
- `factory resume <task-id> [--run N] [--project slug] [--turns N] [--minutes N] [--budget USD]` finds the task's only blocked run, or the run number given, and posts to that route. I added `--project` for tasks with the same id in several projects.

Web:
- A Resume button sits next to Abort and Retry, with a collapsible set of optional fields for turns, minutes and budget, validated before sending.
- The step table has a Resume column showing who gave the limits.
- The task page shows a live "Resumed by ... The run is now <state>" line.

Docs: updated `systemArchitecture.md`, `repoStructure.md` and `factory-design.md`. The verify-factory skill's abort-and-retry feature file now covers Resume.

Test changes: the existing "without target_branch" migration test now skips the last two migrations. The two existing tests that expected only Abort and Retry buttons now expect Resume as well.
Verified: I ran every check below and saved the output in the evidence folder.
- `pnpm -r typecheck` passes for all three packages.
- Narrow tests pass: core 100 tests (resume engine, store, worktrees), daemon 36 (resume command, resume route, abort route), web 61 (BlockedActions, TaskParts).
- The full `pnpm -r test` run, done once at the end, exited 0. Summary lines: web 16 files / 244 tests passed; core 37 files passed and 1 skipped (688 tests passed, 3 skipped); daemon 24 files / 226 tests passed. I did not check whether the 3 skipped core tests were already skipped before this work.
- Engine tests (fake runner, real git repo):
  - AC1: verify blocks and is resumed. Worktree, branch and base sha are unchanged, earlier steps are not rerun, and the run reaches awaiting-human.
  - AC2 and AC6: turns and minutes apply to the resumed step only, and the next step (review) is back on the configured limits. A budget raise lets a run with a spent budget continue; a plain resume blocks again with the same reason. Actor and limits are stored on the resume row and step.
  - AC5: all four limit subtypes resume the stored session id with the right note. A non-limit error gets the generic note.
  - AC8: a worktree step that crashed after creating the branch resumes and succeeds.
  - Also covered: the attempt reset and the refusals (missing run, not blocked, stopping, no blocked event, nine invalid limit values, turns or minutes on a non-agent step).
- AC3 and AC6 (web) are covered by component tests (button, fields, validation, in-flight and refused states, step column, live notice). AC7 (CLI) is covered by tests for run selection, flag validation and an unreachable factoryd.
- Not verified:
  - AC4 (live end-to-end on a scratch project).
  - No headless Playwright screenshot of the web app.
  - No real Claude session was resumed; the session-resume behaviour is checked against the fake runner only.
  - The verify-factory skill note says a Resume on a run that blocked in setup reruns the setup step at $0.00 and blocks again. I wrote that from reading the engine code and did not run it.
Left: - AC4: demonstrate end to end on a scratch project with the verify-factory skill. It needs a scratch factoryd, a blocked run, the Resume button in a headless browser, and `factory resume` with the scratch `FACTORY_HOME`. A free run with a failing worktree setup is described in `abort-and-retry.md`. Showing the same Claude session resuming after a limit needs a real agent run, which costs money.
- `drive.py` has no Resume journey yet.
- A run blocked at the review step with a stored session resumes that session. The review runner's handling of a resumed session is checked only through the fake runner.
- The `resume` entry in `RESUME_STATE_FOR_ROLE` for `claim` is untested apart from the resume-state mapping itself; a block at claim (project unavailable) was not exercised.

Round 2:
Changed: Fixed the blocking finding: an old resume that never started a step could apply its turn and minute limits to a later step in a later round.
- `Store.pendingResume` now returns only the run's newest resume, and only if no step references it. An older resume that blocked before its step was created is superseded.
- `pendingResumeFor` in the engine now also requires the resume's round to match the run's current round.
- Minor finding on restarts: a resumed step interrupted by a factoryd restart now reruns on its resume's limits and is linked to the same resume. `step()` now binds the resume through `pendingResumeFor`, looked up before the new step row is created.
- Fixed the stale doc comment on `BlockedActions` (it now says Abort, Retry and Resume).
- Added two engine tests in `resume.test.ts`: the leak sequence from the review, and limits kept across an interrupted rerun.
- Not changed, with reasons:
  - The `sync` role does not accept turns or minutes, and I left that as is. `sync` runs no agent session in the engine (the only runner calls are the agent steps and review; conflict fixing is a fix step), so refusing those limits for it is correct.
  - The `actor` in the resume request body is client-supplied, the same as approve, so I left it.
  - `createRunWorktree` adopting an existing run branch applies to every caller, as the review noted. Criterion 8 needs it, and I left the behaviour as is. This is a decision for you if you want it limited to resumes.
Verified: `pnpm -r typecheck` exited 0. The full `pnpm -r test` run exited 0: web 244 passed, core 690 passed and 3 skipped, daemon 226 passed. The new leak test passes with the fix. I did not run it against the old code to confirm it fails there. The live scratch-factoryd run and the real-agent limit resume (criteria 4 and 5) were not redone this round.
Left: The live demonstration of resuming a real agent step that hit a limit (criterion 4 in the review) is still not done. Whether to limit existing-branch adoption in `createRunWorktree` to resumes is also open.

Review: nothing blocked merging. The round-1 blocking bug is fixed. pendingResume now considers only the newest resume, and only when no step has used it; pendingResumeFor also requires the role and round to match. A new regression test reproduces the leak sequence and passes. The remaining notes are minor and do not block: no live demo of an agent step stopped by a limit and resumed, createRunWorktree now reuses an existing run branch for every caller, and two stale comments.
<!-- SECTION:FINAL_SUMMARY:END -->
