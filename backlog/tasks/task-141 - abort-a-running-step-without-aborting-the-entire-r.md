---
id: TASK-141
title: abort a running step without aborting the entire run (resumable)
status: Pending Review
assignee:
  - '@factory'
created_date: '2026-12-23T02:58:00Z'
updated_date: '2026-12-23T08:25:42Z'
labels:
  - factory:merging
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
there's a few "oops I made a mistake" or "I forgot something" workflows we need to consider. lets flesh them all out in this task.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Stop step on a run with a running agent step (including plan) should interrupt that step and block the run (outcome names the actor) in the same run, worktree and branch, with no new run and no aborted state.
- [ ] #2 Resume on a stopped run should rerun the same step in the same run and resume the stopped step's session id; a resumed plan step should rerun and park in awaiting-plan.
- [ ] #3 Stop step on a run that is queued, awaiting-plan, awaiting-human, merging, blocked, done or aborted should be refused with 409 not-stoppable, an unknown run with 404, and nothing should change.
- [ ] #4 POST /api/runs/:id/stop-step and `factory stop-step <task-id>` should stop the step and return or print the blocked run, and print the API's message on refusal.
- [ ] #5 Resume should accept an optional note (web box, API `note`, `factory resume --note`) that is stored on the resume record, shown in the step table and added to the resumed step's prompt, and should be refused for steps that run no agent session.
- [ ] #6 Resume with the fresh option should start a new agent session (not the stored session id) with the step's normal prompt plus any note, and a daemon restart of that step should keep its own new session.
- [ ] #7 The task page should show a Stop step button with a confirm step only for runs with a stoppable running step, and after the stop show the note box, the fresh-session checkbox, Resume, Retry and Abort.
- [ ] #8 A stop should be recorded as a run.stepStopped event and a task comment, and the stopped attempt should not count against the step's attempt limit after Resume.
- [ ] #9 Abort, Retry and Resume of blocked and live runs should behave as before; existing tests pass unchanged except those that asserted a blocked plan step is not resumable.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 120 verification plan

### Implementation plan

1. Store (core/store): new migration (next number after the last in migrations.ts) adds `note TEXT` (null) and `fresh INTEGER NOT NULL DEFAULT 0` to `resumes`. Update `NewResume`, `Resume`, `addResume`, `toResume` in store.ts and the store tests; keep `fixture.ts` working.
2. Constants (core/engine/constants.ts): add `[STEP_ROLE.plan]: RUN_STATE.plan` to RESUME_STATE_FOR_ROLE and `STEP_ROLE.plan` to AGENT_STEP_ROLES; add `STOPPABLE_RUN_STATES` (derived from the RESUME_STATE_FOR_ROLE values), `STOP_STEP_ERROR_CODE` ({notFound, notStoppable, stopping}), `RUN_STEP_STOPPED_EVENT`, `stepStoppedOutcome(actor)`, `stepStoppedComment(...)`, `MAX_RESUME_NOTE_CHARS`, `operatorResumeNote(note)` (prompt text: the operator's note on the resume), and a `RESUME_ERROR_CODE.invalidOption` (or reuse invalidLimit with a clearer message) for a note/fresh on a non-agent step. Check other users of RESUME_STATE_FOR_ROLE and AGENT_STEP_ROLES and any test asserting plan is not resumable; update those tests.
3. Engine stopStep (engine.ts): add `StopStepError` and `RunEngine.stopStep(runId, actor)`. Refuse while stopping; 404 unknown run; refuse unless the run is in STOPPABLE_RUN_STATES and in `this.active`. Add the run to `this.aborting`, record the newest step id, fire the run's abort signal and wait on `done` with the abortWaitMs race (extract the wait from abortRunNow into a shared private helper). In one transaction re-read the run, still require a stoppable state, find the step the abort interrupted (newest step above the recorded id with state interrupted; fall back to the role for the run state), set outcome to `stepStoppedOutcome`, `setRunState(blocked)`, append `ENGINE_EVENT.blocked` {runId, step, reason} (so blockedStepRole and Resume work unchanged) and `RUN_STEP_STOPPED_EVENT`. Comment on the task afterwards (failure logged). Remove the run from `aborting` in finally. A step that finished on its own before the signal landed gives `not-stoppable` with nothing changed. Check the plan step: its abort path (`plan()` via runAskableStep) leaves the step interrupted and `process()` returns without blocking when the signal is aborted, which stopStep relies on.
4. Engine resume options: extend `ResumeLimits` (or a new `ResumeOptions`) with `note?: string` and `fresh?: boolean`; validate (note trimmed, non-empty, at most MAX_RESUME_NOTE_CHARS; both refused for non-agent roles) and store them in `addResume`. In `runAskableStep`: let `resume` be the pending resume; treat an interrupted OR failed last step as resumed-from-block when a resume is pending; set `resumeSessionId` to undefined when `resume.fresh` and the resume has not yet been started by a step (use `store.pendingResume`, so a restart of the fresh step does not drop its own new session); append `operatorResumeNote(resume.note)` to the resume note passed to `composePrompt`, for both the resumed-session and fresh-session cases. Apply the same two rules in the review step (engine.ts around lines 1900 to 1950), in verify's own session setup (around line 1674) and in the plan step (buildPlanPrompt already takes a resumeNote). Fresh resume of fix: note that fix needs an implement session to resume (`latestWorkSessionId`), so a fresh fix still uses that; a fresh implement starts a new session; document this.
5. Daemon: `StopStepFn`, `STOP_STEP_STATUS` (404, 409, 503), `POST /api/runs/:id/stop-step` (actor web, or cli from an optional body) returning runDetail; wire through server.ts and factoryd.ts. Extend `resumeRequest` to accept `note` (string) and `fresh` (boolean), reject other unknown fields as before. New `stop-step.ts` CLI module modeled on resume.ts and registered in cli.ts with help text; add `--note` and `--fresh` to `factory resume` and print them in its confirmation line. Run detail already returns each step's `resume` record, so `note` and `fresh` flow through.
6. Web: add `stop-step` to `RunAction` and `ResumeBody` fields `note` and `fresh` in api.ts and types.ts; add `canStopStep` in lib/runs.ts mirroring STOPPABLE_RUN_STATES; ReviewActions.tsx gets a Stop step button with confirm prompt and outcome message ("Step stopped. The run is blocked; Resume continues it.") plus a `not-stoppable` message; BlockedActions.tsx gets a "Note for the agent" textarea and a "Start a fresh session" checkbox next to the limit fields, sent with Resume (disabled for steps with no agent session); the step table's Resume column (resumeCellText in TaskParts.tsx) shows the note and "fresh session". Keep Abort and Retry untouched.
7. Tests next to the existing ones: engine `stop-step.test.ts` (stop in implement, verify and plan; state, event, interrupted step, same run/worktree/branch; refusals for every non-stoppable state; race with a finished step; stopping engine), engine resume tests (note reaches the prompt in both session-resume and fresh modes; fresh passes no resumeSessionId; a restart of a fresh resumed step keeps its own session; note/fresh refused for non-agent steps; plan step resumable and stoppable; stop does not count against MAX_STEP_ATTEMPTS), store migration test, route tests (stop-step and resume body validation), CLI tests, web tests (buttons, confirm, note box, checkbox, resume cell text, `canStopStep`).
8. Docs and memory: update docs/cli.md, docs/web-app.md, docs/workflow.md, docs/troubleshooting.md as the update-docs skill directs; add a "Stop a step" paragraph and the note/fresh/plan changes to `_memory/basicTruths/systemArchitecture.md` (the Resume a blocked run section); add the new sub-features to `.claude/skills/verify-factory/features/abort-and-retry.md`; record the design decision with rejected alternatives (abort then retry; per-step abort controller; resume note stored only in an event; a separate "restart step" action) in `_memory/knowledgeBase/designs/factory-design.md`. Do not add a Backlog decision record.

### Verification plan

### Approach

I read the verify-factory skill and `features/abort-and-retry.md` (scratch FACTORY_HOME, `seed-agent-task.sh`, `drive.py`, headless Playwright, no chrome-devtools MCP). The engine behavior is checked with automated tests on the fake runner; the live check drives the real task page and CLI in a scratch app.

### Acceptance criteria (all new)

1. Engine tests: stopStep on a run with a running agent step (including plan) interrupts that step and blocks the run with outcome "step stopped by <actor>", keeping run id, worktree and branch, with no new run and no aborted state.
2. Engine tests: Resume on the stopped run reruns the same step in the same run and resumes the stopped step's session id; for the plan step it reruns plan and parks in awaiting-plan.
3. Engine and route tests: stop is refused with 409 `not-stoppable` for queued, awaiting-plan, awaiting-human, merging, blocked, done and aborted runs, 404 for an unknown run, 503 when stopping, and nothing changes.
4. Route and CLI tests plus a live call: `POST /api/runs/:id/stop-step` and `factory stop-step <task-id>` stop the step and return or print the blocked run, and print the API's message on refusal.
5. Engine, route, CLI and store tests: Resume accepts an optional note, the note is stored on the resume record and appears in the resumed step's prompt (session-resume and fresh modes), and a note on a non-agent step is refused with nothing changed.
6. Engine tests: Resume with fresh starts a new agent session (no resume session id passed) with the step's normal prompt plus the note; a daemon restart of that fresh step keeps its own new session.
7. Web component tests and a live Playwright run: the task page shows a Stop step button with a confirm only for stoppable runs, and after the stop the blocked actions show a note box, a "Start a fresh session" checkbox, Resume, Retry and Abort; the step table's Resume column shows the note and "fresh session".
8. Tests: the stop is recorded as a `run.stepStopped` event and a task comment, and the stopped attempt does not count against MAX_STEP_ATTEMPTS after Resume.
9. Existing abort, retry, resume and engine tests pass unchanged except the one(s) that asserted a blocked plan step is not resumable, which are updated deliberately.

### Definition of done

The task has no definition of done items.

### Live check

With the verify-factory skill, in a scratch FACTORY_HOME: seed an agent task (`seed-agent-task.sh`), wait for the implement step to run, open its task page with `drive.py`/Playwright, click Stop step and confirm, then type a note and click Resume; later stop again and Resume with "Start a fresh session". Evidence: screenshots of each state, `GET /api/runs/<id>` JSON, `sqlite3 -readonly` output of runs, steps (same run id, interrupted step, session ids differing for the fresh resume and equal for the plain resume) and resumes (note, fresh). Expected cost about $1.00 to $1.50 of agent spend in total (two short agent sessions stopped early), inside the $2 allowance. A $0 recipe (`seed-agent-task.sh blocked`) checks the blocked-actions form without agent spend.

### Edge cases and nearby features to re-check

Stop racing a finishing step; double click on Stop; stop while the engine shuts down; empty or whitespace note; over-long note; note with fresh on review; Abort and Retry on live and blocked runs; Needs-you strip and board card for a stopped run; `factory resume` without the new flags; a blocked plan step now resumable; plan approval after a resumed plan.

### Scenarios

1. Stop a running step and resume with a note
   - One-line spec: The operator stops the running step, adds a forgotten instruction and resumes the same session.
   - Steps:
     1. Start a run and wait until its implement step is running.
     2. Open the task page and see a Stop step button next to Abort.
     3. Click Stop step, see the confirm prompt, click the confirm button.
     4. See the run state become blocked with the reason 'step stopped by web' and the blocked actions with a note box, a fresh-session checkbox, Resume, Retry and Abort.
     5. Check the run id, worktree and branch are unchanged and the implement step is shown as interrupted.
     6. Type a note, click Resume, and see the same run id return to implement with the note in the Resume column and the stored session id reused.
2. Resume with a fresh session
   - One-line spec: The operator restarts the stopped step in a new session instead of resuming the old one.
   - Steps:
     1. Stop a running implement step.
     2. Tick 'Start a fresh session', add a note and click Resume.
     3. See a new step row whose session id differs from the stopped step's and a Resume column entry showing 'fresh session' and the note.
     4. Restart factoryd while that step runs and see the step keep its own new session.
3. Stop and resume the plan step
   - One-line spec: A plan step can be stopped and resumed, then parks for approval.
   - Steps:
     1. Start a run and stop it while the plan step runs.
     2. See the run blocked at plan with Resume offered.
     3. Click Resume and see the plan step rerun and the run park in awaiting-plan.
     4. Open a run blocked by a failed plan step and see Resume now works instead of refusing.
4. Stop step from the CLI
   - One-line spec: `factory stop-step` and `factory resume --note --fresh` work from the terminal.
   - Steps:
     1. Run `factory stop-step <task-id>` for a task with a running step and see a line naming the run and step.
     2. Run `factory resume <task-id> --note 'also handle the empty case' --fresh` and see the run continue.
     3. Run `factory stop-step` for a task with no run in flight and see the API's refusal message and a non-zero exit.
5. Refused stops and bad resume options
   - One-line spec: Runs that cannot be stopped, and notes on steps with no agent, are refused with nothing changed.
   - Steps:
     1. POST stop-step on awaiting-human, awaiting-plan, queued, merging, blocked, done and aborted runs and see 409 not-stoppable each time.
     2. POST stop-step on an unknown run id and see 404.
     3. Resume a run blocked in prepare with a note and see it refused, with the run still blocked.
     4. Send a whitespace-only or over-long note and see 400 bad-request.
6. Race with a step that finishes
   - One-line spec: A stop that arrives as the step ends never leaves the run stuck in flight.
   - Steps:
     1. Stop a run as its step ends and see either a blocked run (stopped) or a 409 refusal.
     2. Click Stop step twice quickly and see the second request refused or ignored with one stop event recorded.
7. Abort and Retry still end the run
   - One-line spec: The whole-run actions are unchanged.
   - Steps:
     1. Abort a live run and see state aborted.
     2. Retry a blocked run and see a new run queued and the old run aborted.
     3. Abort a stopped (blocked) run and see state aborted.

### Expected methods

- AC 1: test
- AC 2: test
- AC 3: test
- AC 4: observed
- AC 5: test
- AC 6: test
- AC 7: observed
- AC 8: test
- AC 9: test

<!-- factory:end run 120 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 24f5f1e0-7c3e-448a-9ba1-19e0fce09c13:
Changed: Stop step, resume with a note, resume in a fresh session, and Resume for a plan step are all implemented. All changes are committed on the task branch in 4 commits.

- **Core engine:** `RunEngine.stopStep` stops only the running step. It marks the step interrupted and blocks the run with the outcome "step stopped by <actor>". The run id, worktree and branch stay, and nothing is aborted. It writes a `run.stepStopped` event and a task comment.
- **Resume options:** `resumeRun` accepts `note` and `fresh`. A `plan` step is now resumable and counts as an agent step. A resumed review now continues the session of its stopped or failed attempt.
- **Store and constants:** a migration adds `note` and `fresh` columns to `resumes`. `constants.ts` gets the stop-step and resume-option constants.
- **Daemon:** `POST /api/runs/:id/stop-step` with a 409 `not-stoppable` / 404 / 503 status map. The resume body takes `note` and `fresh`, and a bad note or option gives 400 `invalid-option`. New `factory stop-step <task-id> [--run N] [--project slug]` command, and `factory resume --note <text> [--fresh]`.
- **Web:** a Stop step button with a confirm step in `ReviewActions`. `BlockedActions` gets a note box and a "Start a fresh session" checkbox, disabled for steps with no agent session. The step table's Resume column shows the note and "fresh session".
- **Docs and memory:** `docs/` pages, the verify-factory abort-and-retry recipe, `_memory/basicTruths/systemArchitecture.md`, and a design section with rejected alternatives in `factory-design.md`. No Backlog decision record was added.

I updated three existing web tests that expected only `["Abort"]` for in-flight runs; they now expect `["Stop step", "Abort"]`. No test asserted that a blocked plan step is not resumable, so none changed for that.
Verified: - **Typecheck:** `pnpm -r typecheck` exits 0.
- **Tests:** `pnpm -r test` exits 0, run after all code changes. The log shows daemon 345 and web 451 passing. A separate run of the core suite before the web and docs edits passed 1490 with 4 skipped.
- **New tests:**
  - Core: 23 `stopStep` tests in `engine.test.ts` using the fake runner. They cover stop in implement, verify and plan, resume with a note, fresh sessions and a restart that keeps its own session, attempt-limit non-counting, every refused state, a double stop, and a stop racing a finishing step.
  - Store: a test for the migration and the `note`/`fresh` columns.
  - Daemon: route and CLI tests for stop-step, `--note` and `--fresh`.
  - Web: component and lib tests for the Stop step button, the note box, the checkbox and the Resume column text.
- **Not done:**
  - The live scratch-app run with Playwright was not done. It is left for the verify step.
  - The opus adversarial review was started but its result had not come back when I stopped, so it is unreviewed.
  - A background wait command I started for it may still be running.
  - The docs subagent did not re-run the screenshot script, so `docs/images/blocked-run.png` and `docs/images/review-actions.png` probably show the old buttons.
Left: - Read the adversarial review result (an opus subagent) and fix any real bugs it reports. Re-run typecheck and tests if code changes.
- Stop the background wait command that polls the review output file.
- Run the live check with the verify-factory skill. That means a scratch factoryd, then Stop step from the task page and the CLI, Resume with a note, Resume with a fresh session, and a stop and resume of the plan step.
- Re-run the docs screenshot script so the blocked-run and review-actions images show the new controls.
Evidence: typecheck.log: output of `pnpm -r typecheck` for all packages, exit code 0.
tests-all.log: output of `pnpm -r test` for core, daemon and web, exit code 0. It was run after all code changes.

Fix round 2 (merge conflict), session 24f5f1e0-7c3e-448a-9ba1-19e0fce09c13:
Changed: Resolved the merge conflicts in `engine.ts` and `engine.test.ts` and committed the merge (16365d5). In `runAskableStep`'s prompt composer I kept main's rule that a resumed session gets only the note, since the stored session already holds the full step prompt. The operator's resume note is appended to that note, and the fresh-session path still sends the full prompt. In the test file I merged the import lists from both sides.
Verified: No conflict markers remain. `pnpm -r typecheck` and `pnpm -r test` both exit 0 after the merge, and the logs are saved.
Left: 
Evidence: round-2/typecheck.log: `pnpm -r typecheck` after the merge, exit 0.
round-2/tests-all.log: `pnpm -r test` for all packages after the merge, exit 0.
Verdicts:
- s27: addressed, Resolved both conflicted files, kept the stop-step and resume-note changes together with main's changes, and committed the merge.

Fix round 3 (failed verify), session 24f5f1e0-7c3e-448a-9ba1-19e0fce09c13:
Changed: Added `hookTimeout` to `packages/core/vitest.config.ts`, set to the existing 60 s test timeout. The failing `merge.test.ts` `beforeEach` runs git setup, and under a full `pnpm -r test` run it hit vitest's 10 s default hook limit. No test was weakened, skipped or deleted, and no source code changed.
Verified: `merge.test.ts` passed on its own (78 tests) before the change. After it, the full `pnpm -r test` exited 0. The hook timeout is a load flake, not caused by this task's changes, so the reproduction is only the single-file rerun and the full-suite pass.
Left: 
Evidence: round-3/tests-all.log: `pnpm -r test` for all packages after the config change, exit 0.
Verdicts:
- s85: addressed, The failure was a 10 s beforeEach hook timeout (git setup) under load, not an assertion. Raised hookTimeout to the same 60 s as the test timeout in packages/core/vitest.config.ts; the full suite now exits 0.

Review of run 120 by opus: nothing blocks merging
Stop step, resume notes and fresh sessions work across the engine, API, CLI and web, and the earlier choices s82, s83 and s84 stand. One yellow bug: a Resume of a run stopped just after its step finished drops the operator's note and fresh flag without saying so. Also, the stop-versus-finish race test accepts both outcomes and could not catch a wrong one, and the CLI success line labels the step by the run state.

Evidence for run 120: 11 pass, 0 fail
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-141?run=120

Fix round 4 (human comment), session 24f5f1e0-7c3e-448a-9ba1-19e0fce09c13:
Changed: - `stopStep` now stops a run only when the abort actually interrupted the running step. If the step finished cleanly before the signal, ignored the signal past the abort wait, or no step was running, it refuses with 409 `not-stoppable`. It changes nothing and writes no event or comment, and the run carries on normally. This removes the old case of blocking at the state's step with a finished step, where a note or fresh option on Resume was silently dropped.
- `resumeRun` now refuses a `note` or `fresh` with `invalid-option` when the resumed role already has a done step in the round (plan excluded, since send-back revisions leave earlier done plan steps). Run states from before this fix still can't lose a note silently.
- `factory stop-step` now prints the role of the step that was actually interrupted, read from the returned run detail, for example `base-sync`. It no longer prints the run state read from the listing taken before the stop.
- Replaced the race test that accepted either outcome. There is now one test for the step that finishes just before the signal and one for the session that ignores the signal. Each asserts the exact refusal, no `run.stepStopped` or `run.blocked` event, no stop comment, and that the run carries on. The finish-first test also checks the run reaches awaiting-human afterwards. A third test covers the note refusal.
- Commit: `TASK-141: refuse a stop when the step ended on its own, refuse a note on a finished step, CLI names the stopped step`.
Verified: `pnpm -r typecheck` and `pnpm -r test` both exit 0, with the logs saved. The 25 `stopStep` tests pass, including the three new ones.

Not observed live: the open verify items `s136`, `s137`, `s138`, `s139` (live checks of AC 3, AC 6, the race, and Abort and Retry) are for the verify step. I did not run a scratch factoryd.

I did not change the web page. `s132` (Stop step button shown on state alone) is unchanged; the engine's 409 and the page's "may have just finished" message cover it.
Left: Live checks of the race, Abort and Retry, the remaining refusal states and the daemon-restart case are left for the verify step with a scratch factoryd.
Evidence: round-4/typecheck.log: `pnpm -r typecheck` after the fixes, exit 0.
round-4/tests-all.log: `pnpm -r test` for all packages after the fixes, exit 0.
Verdicts:
- s128: addressed, stopStep now refuses (not-stoppable, nothing changed) when the stepped finished or ignored the signal, so no run is blocked at a done step. resumeRun also refuses note/fresh for a role with a done step in the round. Test covers the refusal.
- s129: addressed, Replaced the either-outcome test with deterministic tests for the finish-clean and ignore-signal paths, each asserting the exact refusal, no events or comments, and what follows.
- s130: addressed, stop-step CLI line now uses the role of the newest interrupted step in the returned run detail (falls back to the run state only if absent); test uses base-sync.

Fix round 5 (merge conflict), session 24f5f1e0-7c3e-448a-9ba1-19e0fce09c13:
Changed: Resolved the three merge conflicts and committed the merge.

- **`api-routes.ts`:** kept both the `STOP_STEP_STATUS` map and main's new `ASSIGN_STATUS` map.
- **`server.ts`:** combined the imports, keeping main's `AssignToFactoryFn` import and the `StopStepFn` type from this task.
- **`TaskPage.tsx`:** combined the import to `canResolveConflicts, isActive, stoppedStepRole`.

No other code changed.
Verified: No conflict markers remain in those files. `pnpm -r typecheck` and `pnpm -r test` both exit 0 after the merge, and the logs are saved. I built core before typechecking so the daemon saw the current exports.
Left: The open items marked for verify (`s136`, `s137`, `s138`, `s139`: live checks of AC 3, AC 6, the race, and Abort and Retry) still need a live run with a scratch factoryd. That is outside this round.
Evidence: round-5/typecheck.log: `pnpm -r typecheck` after the merge, exit 0.
round-5/tests-all.log: `pnpm -r test` for all packages after the merge, exit 0.
Verdicts:
- s155: addressed, Resolved the conflicts in api-routes.ts, server.ts and TaskPage.tsx, keeping both sides' changes, and committed the merge; typecheck and the full test suite pass.

Fix round 6 (failed verify), session 24f5f1e0-7c3e-448a-9ba1-19e0fce09c13:
Changed: - **Real bug fixed (open item s198):** `blockedStepRole` in `engine.ts` took the oldest `run.blocked` event, because `listEvents` returns newest first and the code used `.at(-1)`. After a second stop, Resume would have restarted the step of the first stop. It now reads `.at(0)`, the newest event. A new engine test, "resumes the step of the latest stop, not of an earlier one", fails with the old code and passes with the fix.
- **Flaky test fixed (s200):** `projects-sync.test.ts` "re-syncs when config.yml changes" waits for a file-watcher event. Its `waitFor` limit was 3 s and timed out when `pnpm -r test` ran every package at once. I raised the default to 15 s and added a comment. It passed alone. The test and its assertions are unchanged.
Verified: `pnpm -r typecheck` and `pnpm -r test` both exit 0 after the changes, and the logs are saved. I confirmed the new test fails without the `.at(0)` fix. I ran the full suite once and did not rerun it to check the watcher test's stability.
Left: The verify-step items (live checks of AC 3, AC 6, the stop-versus-finish race, and Abort and Retry) still need a live scratch factoryd run. They are not part of this round. `runEvent` in `engine.ts` also picks the first match with `.at(-1)` on newest-first events, but that is outside this task and I did not change it.
Evidence: round-6/typecheck.log: `pnpm -r typecheck` after the fixes, exit 0.
round-6/tests-all.log: `pnpm -r test` for all packages after the fixes, exit 0.
Verdicts:
- s200: addressed, The config.yml watcher test passes alone and timed out only under full-suite load (3 s wait). Raised its waitFor default to 15 s; no assertions changed. The full pnpm -r test run now exits 0. Also fixed the real bug behind open item s198 (Resume used the oldest blocked event) with a regression test.

Review of run 120 by opus: blocks merging
The stop, resume-with-note and fresh-session paths are built and tested. One red bug remains: when a stop arrives just as a step ends, RunEngine.stopStep refuses it, but the run's work has already been cancelled and nothing restarts it, so the run stalls until factoryd restarts. The engine test for that race calls processNext() by hand, which hides the stall. Separately, the design document still describes the old race behaviour.

Fix round 7 (review), session 24f5f1e0-7c3e-448a-9ba1-19e0fce09c13:
Changed: - **Stall fixed (s244):** `stopStep` now calls `this.kick()` in its `finally` block after it removes the run from `aborting`. A refused stop has already fired the run's abort signal, which ends the run's work between steps. Without the kick the scheduler never looked at the run again, and it stayed in `implement` until something else restarted the engine.
- **New tests (s244, s129):** Two new engine tests drive the real scheduler with `start()`, with no manual `processNext()`. In the first, the session finishes cleanly just as the signal arrives. In the second, the stop lands between two steps with no step running, using a held `getTask` call. Each test asserts the exact `not-stoppable` refusal, no `run.stepStopped` or `run.blocked` event, no stop comment, and that the run reaches awaiting-human. This replaces the earlier tests that called `processNext()` by hand. The ignore-the-signal test stays as a separate path.
- **Design text (s245):** The "Stop a step" section of `factory-design.md` now says a stop is accepted only when the abort interrupted a running step. In the other cases (step finished first, signal ignored past the wait, or no step running) the stop is refused with nothing recorded and the run carries on. It also notes that `resumeRun` refuses a note or fresh option for a role that already has a done step in the round.
Verified: `pnpm -r typecheck` and `pnpm -r test` both exit 0 after the changes, and the logs are saved. I removed the kick and reran the two new tests: both failed after 20 s with the run stuck in flight. With the kick restored, they pass.
Left: The open verify items (`s136`, `s137`, `s138`, `s139`: live checks of AC 3, AC 6, the race, and Abort and Retry) still need a live scratch factoryd run.
Evidence: round-7/typecheck.log: `pnpm -r typecheck` after the changes, exit 0.
round-7/tests-all.log: `pnpm -r test` for all packages after the changes, exit 0.
Verdicts:
- s129: addressed, Race tests are deterministic and each asserts its own outcome: finish-clean and between-steps cases assert the refusal, no events or comments, and that the scheduler carries the run to awaiting-human; the ignore-signal case asserts refusal and a normal finish.
- s244: addressed, stopStep kicks the scheduler in finally after clearing aborting. The two new scheduler-driven tests fail without the kick and pass with it, covering both the finished-step and the between-steps stall.
- s245: addressed, Rewrote the sentence in factory-design.md to describe the refusal and that the run carries on.

Review of run 120 by opus: nothing blocks merging
The round 6 problems are fixed. stopStep now refuses any stop that did not interrupt a step and kicks the scheduler; the race tests are deterministic, and the design document matches the code. Two minor problems are left: the ignore-the-signal race test does not show the run continuing, and the web form disables the note and fresh-session inputs for a run stopped during a helper step such as base sync.

Evidence for run 120: 11 pass, 0 fail
The review found nothing that blocks merging after 3 automatic fix rounds.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-141?run=120

Fix round 8 (human comment), session 24f5f1e0-7c3e-448a-9ba1-19e0fce09c13:
Changed: - **Web form after a helper-step stop (s299):** the run detail response (`GET /api/runs/:id`) now has `blockedStep`, the role of the newest `run.blocked` event for the run, which is the step Resume restarts. It is null when the run is not blocked. `TaskPage` now passes that role to `BlockedActions`, falling back to the old newest-step lookup (`stoppedStepRole`) only if the field is absent. A stop during a helper step such as base-sync now leaves the note box and the fresh-session checkbox enabled for the resumed step (for example verify), matching what the engine accepts.
- **Ignore-the-signal race test (s298):** TASK-S12 now runs the real scheduler with `start()`. It releases the gate after the refused stop, then checks that the run reaches awaiting-human with a null outcome, the one implement step is done, and no stop event or comment was written.
Verified: `pnpm -r typecheck` and `pnpm -r test` both exit 0 after the changes, and the logs are saved. A new route test checks `blockedStep`: the newest event's role wins over an older one and over another run's event, and it is null once the run is not blocked. The 27 `stopStep` engine tests pass. I did not add a web test for the `TaskPage` change, and I did not drive a helper-step stop live.
Left: The live-verification items (`s136` AC 3, `s307` AC 5 and `s308` AC 8 shown without limits, plus the earlier ones) still need a live scratch factoryd run.
Evidence: round-8/typecheck.log: `pnpm -r typecheck` after the changes, exit 0.
round-8/tests-all.log: `pnpm -r test` for all packages after the changes, exit 0.
Verdicts:
- s298: addressed, TASK-S12 now uses the scheduler (start()), releases the gate after the refusal, and waits for awaiting-human with a null outcome, one done implement step and no stop event or comment.
- s299: addressed, Run detail exposes blockedStep from the latest run.blocked event; TaskPage passes it to BlockedActions, so the note and fresh controls follow the role the engine resumes. Route test covers the field.

Review of run 120 by opus: nothing blocks merging
The round-8 fixes work. TASK-S12 now shows the scheduler carrying the run on after a refused stop (s298), and the run detail's `blockedStep` field lets the web form enable the note and fresh-session inputs after a stop during a helper step (s299). I found no new problems, and every earlier choice stands.

Evidence for run 120: 12 pass, 0 fail
The review found nothing that blocks merging after 3 automatic fix rounds.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-141?run=120
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-23T03:00:13Z

---

executor: factory
run: 120
question: TASK-141 plan: two scope choices before I write the plan. I have already traced the code.

What exists today: Abort and Retry end the whole run, and both already work on a run with live work (RunEngine.abortRun, POST /api/runs/:id/abort, the Abort button in ReviewActions). Resume (RunEngine.resumeRun, POST /api/runs/:id/resume, `factory resume`, BlockedActions) only works on a `blocked` run and picks the interrupted session back up. Nothing stops only the running step and leaves the run resumable.

My proposal: a new "Stop step" action (RunEngine.stopStep, POST /api/runs/:id/stop-step, a button on the task page next to Abort, and `factory stop-step <task-id>`). It fires the run's abort signal, waits for the step to end, marks that step interrupted (not failed), then moves the run to `blocked` with a `run.blocked` event naming the step and the outcome "step stopped by <actor>". The existing Resume button, `factory resume` and the Needs-you strip then work unchanged, and Resume restarts the same Claude session in the same worktree. No schema migration. Abort and Retry behave as before.

Q1. Which steps can be stopped?
 (a) Only steps Resume can already restart: implement, fix, verify, review, sync, evidence, claim, prepare, worktree. Stop on a run in `plan`, `queued`, `awaiting-*` or `merging` is refused with a clear message. Recommended: it adds no new resume paths.
 (b) Also the plan step, which means teaching Resume to restart a plan step. This is bigger and touches plan approval.

Q2. Does this task include the "I forgot something" half, an optional operator note on Resume that goes into the resumed session's prompt (for example "also handle the empty case")?
 (a) No. Stop step only; the resume prompt keeps its existing interruption note. Recommended: smaller and testable on its own; the note can be a follow-up task.
 (b) Yes. Add an optional `note` field to Resume (API body, `factory resume --note`, a text box in BlockedActions), stored on the resumes row (needs a migration) and shown in the step table.

Which do you want for Q1 and Q2? If you say "recommended" I will plan (a) and (a).

---

author: factory
created: 2026-12-23T03:09:03Z

---

executor: factory
run: 120
reply: 1 b
2b

but also i might want to restart the step fresh rather than resume the session

---

author: factory
created: 2026-12-23T03:10:13Z

---

executor: factory
run: 120
plan: waiting for approval

---

author: factory
created: 2026-12-23T03:15:01Z

---

executor: factory
run: 120
plan: approved by web
acceptance criteria proposed to add:
- Stop step on a run with a running agent step (including plan) should interrupt that step and block the run (outcome names the actor) in the same run, worktree and branch, with no new run and no aborted state.
- Resume on a stopped run should rerun the same step in the same run and resume the stopped step's session id; a resumed plan step should rerun and park in awaiting-plan.
- Stop step on a run that is queued, awaiting-plan, awaiting-human, merging, blocked, done or aborted should be refused with 409 not-stoppable, an unknown run with 404, and nothing should change.
- POST /api/runs/:id/stop-step and `factory stop-step <task-id>` should stop the step and return or print the blocked run, and print the API's message on refusal.
- Resume should accept an optional note (web box, API `note`, `factory resume --note`) that is stored on the resume record, shown in the step table and added to the resumed step's prompt, and should be refused for steps that run no agent session.
- Resume with the fresh option should start a new agent session (not the stored session id) with the step's normal prompt plus any note, and a daemon restart of that step should keep its own new session.
- The task page should show a Stop step button with a confirm step only for runs with a stoppable running step, and after the stop show the note box, the fresh-session checkbox, Resume, Retry and Abort.
- A stop should be recorded as a run.stepStopped event and a task comment, and the stopped attempt should not count against the step's attempt limit after Resume.
- Abort, Retry and Resume of blocked and live runs should behave as before; existing tests pass unchanged except those that asserted a blocked plan step is not resumable.

---

author: factory
created: 2026-12-23T03:15:12Z

---

executor: factory 5479c7c-dirty
run: 120
starting: implement

---

author: factory
created: 2026-12-23T05:25:42Z

---

executor: factory
run: 120
sent back by: web
fix round: 4
comment: Expected: A note or fresh option given on Resume either reaches the next agent step or is refused.
Actual: When the session finishes cleanly just before the abort signal arrives (state still implement, implement step done, verify not started), stopStep blocks the run with role implement (the state's step). Resume stores a resume row for role implement. On rerun, runAskableStep returns early because implement is done, and verify's pendingResumeFor(verify) does not match role implement. The resume row is never consumed, so the note and fresh flag are dropped. The web form enables the note box because stoppedStepRole returns undefined when the newest step is done. Passed, limited: Daemon-restart part verified only by the engine test, not live..
Comments: This is the race the design names ('blocks it at the state's step when the next step had not started'). The window is narrow, but the operator gets no sign that the note was not used. The engine test 'refuses a step that ended on its own...' accepts either outcome and does not check what a later Resume does. Verify reported pass for AC 5, AC 6; review found a problem here.
Proposed fix: In stopStep, when the step that ran has ended as done, block at the next step's role, or refuse with not-stoppable. Otherwise, make resumeRun refuse note/fresh when the resumed role already has a done step in the round. Add a test that resumes such a run with a note and asserts that the note reaches a prompt or that the resume is refused.

Unobserved or weakly checked
🟡 The stop-versus-finish race test accepts both outcomes, so it would not catch a wrong result s129 s136 · AC1 stop step, AC3 refusals change nothing

Expected: One test for each race path, each asserting its own outcome and what follows (for example: refused leaves the run in awaiting-human with no stepStopped event; blocked leaves a resumable run).
Actual: 'refuses a step that ended on its own into a non-stoppable state, changing nothing' asserts only that the outcome is blocked or not-stoppable and that the state is no longer implement. Despite its name, it does not check that nothing changed (events, comments) in the refused case. Passed, limited: Live only for awaiting-human (409) and unknown run (404); queued, awaiting-plan, merging, blocked, done, aborted and 503 by engine tests only..
Comments: Verify did not observe the race live either.
Proposed fix: Make the timing deterministic (release the session before stopWork's wait ends, and separately after). Assert the exact outcome, the events and the comments in each case.

---

author: factory
created: 2026-12-23T05:51:04Z

---

executor: factory
run: 120
blocked: verify
reason: could not rerun the failing tests on the base commit: git worktree add --detach /Users/josh/.factory/runs/120/base-worktree 7385ece21f8b750fd646935dfd3f879b622b8d18 failed (128): Preparing worktree (detached HEAD 7385ece)
Updating files:  24% (192/796)Updating files:  25% (199/796)Updating files:  26% (207/796)Updating files:  27% (215/796)Updating files:  28% (223/796)Updating files:  29% (231/796)Updating files:  30% (239/796)Updating files:  31% (247/796)Updating files:  32% (255/796)Updating files:  33% (263/796)Updating files:  34% (271/796)Updating files:  35% (279/796)Updating files:  36% (287/796)Updating files:  37% (295/796)Updating files:  38% (303/796)Updating files:  39% (311/796)Updating files:  40% (319/796)Updating files:  41% (327/796)Updating files:  42% (335/796)Updating files:  43% (343/796)Updating files:  44% (351/796)Updating files:  45% (359/796)Updating files:  46% (367/796)Updating files:  47% (375/796)Updating files:  48% (383/796)Updating files:  49% (391/796)Updating files:  50% (398/796)Updating files:  51% (406/796)Updating files:  52% (414/796)Updating files:  53% (422/796)Updating files:  54% (430/796)Updating files:  55% (438/796)Updating files:  55% (440/796)Updating files:  56% (446/796)error: unable to create file demo/spec-review/screens/scenario2_step2_after_confirm.png: No space left on device
error: unable to create file demo/spec-review/screens/scenario3_step1_initial.png: No space left on device
error: unable to write file demo/spec-review/screens/scenario3_step2_checked.png
error: unable to create file demo/spec-review/screens/scenario3_step3_after_bulk.png: No space left on device
error: unable to create file demo/spec-review/screens/specification.png: No space left on device
error: unable to create file demo/spec-review/screens/task.png: No space left on device
error: unable to create file demo/spec-review/seed.sh: No space left on device
Updating files:  57% (454/796)fatal: cannot create directory at 'docs': No space left on device

---

author: factory
created: 2026-12-23T06:37:56Z

---

executor: factory
run: 120
resumed by: cli
from step: verify

---

author: factory
created: 2026-12-23T06:38:21Z

---

executor: factory
run: 120
blocked: verify
reason: the verify session ended without an accepted report: it never called submit_report. Free text, fenced JSON and structured output are not read as a report

---

author: factory
created: 2026-12-23T06:39:15Z

---

executor: factory
run: 120
resumed by: cli
from step: verify

---

author: factory
created: 2026-12-23T08:08:08Z

---

executor: factory
run: 120
sent back by: web
fix round: 8
comment: 🟡 The web form disables the note and fresh-session inputs for a run stopped during a helper step, even though the engine accepts them s299 s307 · AC 5 resume note, AC 7 task page controls after stop

Expected: Say a stop lands while a helper step with no resume state of its own is running, such as base sync inside verify. stopStep blocks the run at the state's role (verify), and a note or fresh session on Resume is valid for verify, so the form should allow both.
Actual: TaskPage passes stoppedStepRole(steps), which returns the newest step's role (the helper role). That role is not in AGENT_STEP_ROLES, so BlockedActions disables the note box and the checkbox. The engine resolves the same run to role verify and would accept them. Passed, limited: note text reaching the prompt verified by engine tests, not live.
Comments: This is a narrow case, and the operator can still use the API or CLI. Verify did not exercise a stop during a helper step. Verify reported pass for AC 5, AC 7; review found a problem here.
Proposed fix: Have the web form read the role from the run's latest run.blocked event (the role the engine resumes), or expose that role in GET /api/runs/:id, instead of taking it from the newest step row.

---
<!-- COMMENTS:END -->
