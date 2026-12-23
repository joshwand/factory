---
id: TASK-141
title: abort a running step without aborting the entire run (resumable)
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-23T02:58:00Z'
updated_date: '2026-12-23T03:15:09Z'
labels:
  - factory:claimed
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
<!-- COMMENTS:END -->
