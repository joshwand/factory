---
id: TASK-137
title: resumed session should not repeat full prompt
status: Done
assignee:
  - '@factory'
created_date: '2026-12-22T05:56:00Z'
updated_date: '2026-12-23T03:20:29Z'
labels: []
dependencies: []
type: bug
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
when a session is resumed, it re-renders the entire prompt, which is unnecessary repetition, before adding on the "Your previous run of this step"... info.  Example: TASK-136-r1 session id 31d63062-28f2-4e5b-a6c2-88224b222f57. 

Expected: the only prompt should be the resumeNote: "Your previous run of this step..." since the rest of the prompt is already in context and doesn't need to be repeated.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A step resumed in its stored session after an interruption sends only the interrupted note as its prompt, for plan, implement, fix and verify steps
- [x] #2 A step or review resumed after a block sends only the 'Your previous run of this step was stopped by ...' note as its prompt
- [x] #3 A resumed step with no stored session id still sends the full prompt followed by the note
- [ ] #4 Prompts sent after an operator reply are unchanged (reply text only, or interrupted note plus reply)
- [x] #5 A resumed verify step still receives the dev-server-restarted and submissions-used notes after the resume note
- [x] #6 The first fix step of a round still sends the full fix prompt
- [x] #7 A live run interrupted by a daemon restart resumes with only the interrupted note as the stored prompt and still completes
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 112 verification plan

### Implementation plan

1. In `packages/core/src/engine/engine.ts`, `runAskableStep`'s `composePrompt` (around line 1574): after the two reply branches, add a branch. If `resumeSessionId` is defined (the step is resuming a stored session with no operator reply), return the note alone (`blockedNote ?? INTERRUPTED_NOTE`) followed by `\n\n${replyAddendum}` when there is one. Otherwise keep `fresh(...)`. Move the `resumeSessionId` computation above `composePrompt` if needed (it is already computed before it at line 1561). Because every askable step (plan, implement, fix, verify) shares this function, all four are covered. The fix step's first attempt has `s.resumeSessionId` undefined (it uses `latestWorkSessionId` separately), so it keeps the full fix prompt.
2. Same branch must not skip needed side effects: verify and plan builders are only called inside `fresh`, so check nothing in them has side effects the resume path now skips (e.g. `approvedPlanForImplement` is called in implement before composePrompt; leave it). `buildVerifyPrompt` input values computed before it (diff, testRun) are unaffected.
3. Review step (`engine.ts` ~line 1924): when `resumedFromBlock && failedBefore.sessionId` is set, pass only `this.blockedResumeNoteFor(failedBefore)` as the prompt; otherwise keep `buildReviewPrompt`. Extract a small helper if it reads better. Do not change the interrupted-review path (fresh session).
4. Add constants only if a new literal is needed (none expected; reuse `INTERRUPTED_NOTE` and `blockedResumeNoteFor`).
5. Update tests in `packages/core/src/engine/engine.test.ts` where they assert a full prompt on a resumed run (lines near 1012, 1470, 3475, 3830, 3957, 4625, 4656, 5733 use `toContain(INTERRUPTED_NOTE)`; tighten to equality with the note where the session id is resumed). Add cases: blocked-then-resumed implement, verify and review send exactly the note and set `resumeSessionId`; interrupted step with a session id sends the note only; interrupted step without a session id sends the full prompt plus note; verify resume keeps the dev-server-restarted addendum; the first fix step still sends the full fix prompt; reply-after-ask is unchanged.
6. Run `pnpm -r build` and the core test suite (`pnpm -r test`, with `export PATH="$HOME/.asdf/shims:$PATH"`).

### Verification plan

### Approach
Unit tests in the engine test file drive the engine with the fake runner and assert the exact prompt and `resumeSessionId` of the resumed call. One live check uses the verify-factory skill (scratch factoryd via `launch.sh`, `drive.py`/CLI, `cleanup.sh`).

### Criteria
1. Interrupted implement resumed with a session id: the runner input prompt equals the interrupted note and `resumeSessionId` is set (test).
2. Same for plan, verify and fix steps (test, one case each).
3. Blocked-then-resumed steps (implement, verify, review) send exactly the "Your previous run of this step was stopped by ..." note (test). Live: in the scratch project, run the `plain` task from `seed-agent-task.sh`, approve the plan, run `factory restart --now` during implement, and read the resumed step's stored prompt/session transcript to confirm it is the interrupted note only. Expected cost about $0.25, within the $2 allowance.
4. Interrupted step with no stored session id still sends the full prompt plus the note (test).
5. Reply-after-question prompts are unchanged, including the interrupted-then-reply form (existing and new test).
6. Verify resume keeps the dev-server-restarted and submissions-used notes after the note (test).
7. First fix step of a round keeps the full fix prompt (test).
Regression: re-run the whole core test suite and the `agent-question` or `plan-to-review` journey is not needed beyond the live check; confirm the run in the live check still reaches awaiting-human.

Evidence: test output, the CLI/sqlite transcript of the resumed prompt, and doctor.sh output before the drive. Run `cleanup.sh` afterwards.

### Scenarios

1. Resume after daemon restart
   - One-line spec: An interrupted implement step resumes with only the interrupted note.
   - Steps:
     1. Launch the scratch factoryd and seed the plain agent task, then approve the plan
     2. Run `factory restart --now` while implement runs
     3. Wait for the run to resume and read the resumed step's prompt
     4. Confirm the prompt is only the interrupted note and the session id matches the earlier step
     5. Confirm the run reaches awaiting-human
2. Resume after limit block
   - One-line spec: A step blocked by a limit and resumed sends only the 'stopped by' note.
   - Steps:
     1. In a test, make implement hit the turn limit and block the run
     2. Resume it with a higher limit
     3. Assert the prompt equals the stopped-by note and resumeSessionId is the earlier session
     4. Repeat for verify and review
3. Interrupted with no session
   - One-line spec: A step interrupted before any session started gets the full prompt.
   - Steps:
     1. In a test, interrupt a step with no stored session id
     2. Rerun it
     3. Assert the prompt contains the full step text and the interrupted note, and no resumeSessionId
4. Reply after question
   - One-line spec: Prompts sent after an operator reply are unchanged.
   - Steps:
     1. Ask a question, reply, resume
     2. Assert the prompt is the reply prompt only
     3. Interrupt after the reply and resume; assert interrupted note plus reply
5. First fix step
   - One-line spec: The first fix step still sends the whole fix prompt.
   - Steps:
     1. Start a fix round after review
     2. Assert the prompt includes the fix text and resumeSessionId is the implement session

### Expected methods

- AC 1: test
- AC 2: test
- AC 3: observed
- AC 4: test
- AC 5: test
- AC 6: test
- AC 7: test

<!-- factory:end run 112 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session da127b1a-5cb3-4db5-8357-455184790379:
Changed: In packages/core/src/engine/engine.ts, a step that resumes a stored session with no operator reply now sends only the resume note: the interrupted note, or the "stopped by ..." note after a block. This covers plan, implement, fix and verify steps through composePrompt in runAskableStep. The verify dev-server-restarted and submissions-used notes are still appended after the note. A review resumed after a block with a stored session id sends only the blocked-resume note. Steps with no stored session id, the first fix step of a round, the interrupted review (fresh session) and prompts after an operator reply are unchanged. Tests in engine.test.ts: the interrupted-prompt assertions for implement, verify, fix and plan now check equality with the note (implement and plan were also changed from toContain). New tests cover an implement step blocked on a limit then resumed, a review blocked on a limit then resumed, and an interrupted implement with no session id. Committed as 613d203.
Verified: `pnpm -r build && pnpm -r test` exit 0. The engine test file also passes alone (exit 0). Not directly tested: a blocked-then-resumed verify step, and a dedicated test for the verify addendum after the note (that code path is unchanged). The interrupted-then-reply form is covered by the existing test at line 1470.
Left: The live scratch run is not done (AC 7: restart the daemon mid-implement and read the stored prompt of the resumed step). It is left for the verify step. I started no background processes.
Evidence: /Users/josh/.factory/runs/112/evidence/core-engine-tests.log: engine test file run, exit 0
/Users/josh/.factory/runs/112/evidence/build-and-all-tests.log: pnpm -r build and pnpm -r test across all packages, exit 0

Review of run 112 by opus: nothing blocks merging
The engine change correctly sends only the interrupted or stopped-by note when a step resumes its stored session, and keeps the full prompt when there is no session id, for the first fix step and after replies. The runner still adds the backlog-ownership paragraph to every resumed prompt. Test coverage is thin for verify after a block, for the verify notes' order after the resume note, and the new tests use length and regex checks instead of exact ones.

Evidence for run 112: 9 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-137?run=112

Fix round 2 (human comment), session da127b1a-5cb3-4db5-8357-455184790379:
Changed: Edited in the worktree but NOT committed. (1) packages/core/src/runner/sdk-runner.ts: buildPromptHeader now sends only the "[factory] ..." title line when input.resumeSessionId is set, and leaves out the ownership notice (the reviewer's proposed fix for s60). A new test in sdk-runner.test.ts checks this. (2) packages/core/src/engine/engine.test.ts: implement and review blocked-on-limit tests now assert the exact limitResumeNote("turn limit"). I added a helper that records exitSubtype "error_max_turns" on the failed step, as the real runner does, because the fake runner does not. New tests cover a blocked-on-error implement step (exact blockedResumeNote("crashed")) and a blocked verify step resumed after a limit. A new test covers an interrupted verify step with a dev server and one prior submission, asserting the prompt equals INTERRUPTED_NOTE, then devServerRestartedNote(url), then submissionsUsedNote(1). The first-fix test also asserts the fix prompt does not contain the interrupted note.
Verified: Not verified. An earlier run in this round failed: the stopped-by tests expected the limit note but received the generic blocked note. I fixed that by recording the exit subtype in the tests, and fixed the devServerRestartedNote import (it comes from ./prompt.js). One timeout in "starts a verify round after a review round when the cap leaves one" was seen while other worktrees were loading the machine. I have not confirmed it is only load. The re-run of engine.test.ts and sdk-runner.test.ts was still in progress when I stopped, and I have no result for it. The full `pnpm -r build && pnpm -r test` was not re-run after this round's edits.
Left: Read the result of the re-run (output goes to /tmp/t137.out, ending in "exit N"). Fix any failures, re-run through save_check so the log has an exit code, run `pnpm -r build && pnpm -r test`, and commit. A background vitest I started may still be running; check `ps` and stop it. The first-fix full prompt (AC 6) is still shown only by the existing round-2 fix test plus the new not-contain assertion. I added no test for the answered-question-then-block case (s64).
Evidence: /Users/josh/.factory/runs/112/evidence/round-2/round-2/core-tests-engine-and-runner.log: an earlier, FAILING run from this round (exit 1). It is not evidence that the changes pass. No passing log was saved this round.
Verdicts:
- s61: addressed, Added an interrupted-verify test with a dev server and one prior submission that asserts the prompt equals INTERRUPTED_NOTE, the dev-server-restarted note, then the submissions-used note. It has not been confirmed passing.
- s62: addressed, The implement and review tests now assert limitResumeNote exactly, and I added blocked-verify and blocked-on-error (blockedResumeNote) tests. None have been confirmed passing.

Review of run 112 by opus: nothing blocks merging
Round 2 removes the backlog-ownership notice from resumed prompts (operator request s60), with an exact sdk-runner test and a live 247-character resumed prompt. The new engine tests use exact assertions for the stopped-by, blocked-on-error and ordered verify notes. Only a minor mismatch remains: the runner and the engine use different checks for whether a session id is set.

Evidence for run 112: 9 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-137?run=112

Fix round 3 (human comment), session da127b1a-5cb3-4db5-8357-455184790379:
Changed: The engine and runner now use the same truthiness test for a resume session id. The edits are in engine.ts composePrompt (`if (resumeSessionId)`) and sdk-runner.ts buildPromptHeader, which already matched options.resume. An empty-string id is treated as a fresh session, with the full prompt and ownership notice. This round's commit also contains round 2's work, which had not been committed: the ownership notice is left out of resumed prompts (title line only), the stopped-by tests assert exact notes, and there are new tests for blocked-on-error implement, blocked verify and the interrupted verify with dev-server and submissions notes. Added a runner test for the empty-string id. The commit is 955d4c2.
Verified: `vitest run` on sdk-runner.test.ts and engine.test.ts exits 0. `pnpm -r build && pnpm -r test` exits 0 across all packages. Both logs were saved with exit codes. No live daemon run was done this round.
Left: Two vitest processes from the TASK-137-r1 path were still running when I finished. I could not stop them with pkill and did not confirm whether they are mine, so they may be leftovers from the earlier session and need stopping. The open items s66, s67 and s69 (how AC 3, AC 4 and AC 6 were demonstrated) are for the verify step. The round 2 first-fix test added only a not-contain assertion on the fix prompt. The case of a blocked step with an earlier answered question (s64) has no test.
Evidence: /Users/josh/.factory/runs/112/evidence/round-3/core-engine-and-runner-tests.log: engine.test.ts and sdk-runner.test.ts, exit 0
/Users/josh/.factory/runs/112/evidence/round-3/build-and-all-tests.log: pnpm -r build and pnpm -r test, exit 0
Verdicts:
- s112: addressed, composePrompt and buildPromptHeader now use a truthiness check, matching sdk-runner's options.resume check. A new runner test confirms an empty id keeps the ownership notice and the step prompt.

Review of run 112 by opus: nothing blocks merging
The diff meets all seven acceptance criteria. Live evidence shows the resumed implement prompt is the 247-character title line plus interrupted note, against a 4700-character first prompt, and the round 3 fix lines up the truthiness checks in the engine and the runner. I found two minor points: the sendBack revision test no longer checks that the revision text reaches the plan session, and a resumed verify session gets no restatement of the new factory test run's result.

Evidence for run 112: 10 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-137?run=112
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-22T06:02:46Z

---

executor: factory
run: 112
plan: waiting for approval

---

author: factory
created: 2026-12-22T08:58:42Z

---

executor: factory
run: 112
plan: approved by web
acceptance criteria proposed to add:
- A step resumed in its stored session after an interruption sends only the interrupted note as its prompt, for plan, implement, fix and verify steps
- A step or review resumed after a block sends only the 'Your previous run of this step was stopped by ...' note as its prompt
- A resumed step with no stored session id still sends the full prompt followed by the note
- Prompts sent after an operator reply are unchanged (reply text only, or interrupted note plus reply)
- A resumed verify step still receives the dev-server-restarted and submissions-used notes after the resume note
- The first fix step of a round still sends the full fix prompt
- A live run interrupted by a daemon restart resumes with only the interrupted note as the stored prompt and still completes

---

author: factory
created: 2026-12-22T08:58:45Z

---

executor: factory b3c7e59-dirty
run: 112
starting: implement

---

author: factory
created: 2026-12-22T09:34:15Z

---

executor: factory
run: 112
sent back by: web
fix round: 2
comment: 🟡 The runner still prepends the full backlog-ownership notice to every resumed prompt s60 s65 · AC 1: interrupted resume sends only the note, AC 2: blocked resume sends only the stopped-by note

Expected: Per the description, the only prompt on resume should be the resume note, since the session already holds the rest.
Actual: resumed-prompt-full.txt shows the resumed prompt as the [factory] title line, the full 'Factory owns this task's status...' paragraph (FACTORY_TASK_OWNERSHIP_NOTICE added in sdk-runner.ts), then the interrupted note. Passed, limited: No dedicated test for a verify step resumed after a block.
Comments: The verify report calls this the runner's 'short header' and does not mention the repeated paragraph. It is about 400 characters, a big reduction from 4367, but it is still repeated text. Verify reported pass for AC 1, AC 2; review found a problem here.
Proposed fix: Skip FACTORY_TASK_OWNERSHIP_NOTICE in sdk-runner when input.resumeSessionId is set

---

author: factory
created: 2026-12-22T10:04:36Z

---

executor: factory
run: 112
blocked: fix
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-22T21:40:49Z

---

executor: factory
run: 112
resumed by: web
from step: fix
limits: 30 minutes

---

author: factory
created: 2026-12-22T21:57:15Z

---

executor: factory
run: 112
sent back by: web
fix round: 3
comment: The runner and the engine use different checks for whether a step is resuming a session s112 · AC 1: interrupted resume sends only the note

Expected: The same test (truthy, or not undefined) decides both whether the SDK resumes the session and whether the full prompt and ownership notice are left out.
Actual: sdk-runner.ts:209 sets options.resume only when resumeSessionId is truthy. buildPromptHeader (line 114) and engine composePrompt (line 1589) use !== undefined. With an empty-string id, a fresh session would get only the note and no step prompt.
Comments: The engine reads the id via last?.sessionId ?? ..., so this happens only if an empty string is ever stored. Low risk. Verify reported pass for AC 1; review found a problem here.
Proposed fix: Use one truthiness check in all three places, or normalise empty ids to undefined where the engine reads resumeSessionId.

---

author: factory
created: 2026-12-23T03:20:28Z

---

executor: factory
run: 112
merged: 891d0a02afeeed34d5342542a758f6706112dd03
branch: main
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 112 (branch factory/TASK-137-r1) into main as commit 891d0a02afeeed34d5342542a758f6706112dd03.

Round 1:
Changed: In packages/core/src/engine/engine.ts, a step that resumes a stored session with no operator reply now sends only the resume note: the interrupted note, or the "stopped by ..." note after a block. This covers plan, implement, fix and verify steps through composePrompt in runAskableStep. The verify dev-server-restarted and submissions-used notes are still appended after the note. A review resumed after a block with a stored session id sends only the blocked-resume note. Steps with no stored session id, the first fix step of a round, the interrupted review (fresh session) and prompts after an operator reply are unchanged. Tests in engine.test.ts: the interrupted-prompt assertions for implement, verify, fix and plan now check equality with the note (implement and plan were also changed from toContain). New tests cover an implement step blocked on a limit then resumed, a review blocked on a limit then resumed, and an interrupted implement with no session id. Committed as 613d203.
Verified: `pnpm -r build && pnpm -r test` exit 0. The engine test file also passes alone (exit 0). Not directly tested: a blocked-then-resumed verify step, and a dedicated test for the verify addendum after the note (that code path is unchanged). The interrupted-then-reply form is covered by the existing test at line 1470.
Left: The live scratch run is not done (AC 7: restart the daemon mid-implement and read the stored prompt of the resumed step). It is left for the verify step. I started no background processes.

Round 2:
Changed: Edited in the worktree but NOT committed. (1) packages/core/src/runner/sdk-runner.ts: buildPromptHeader now sends only the "[factory] ..." title line when input.resumeSessionId is set, and leaves out the ownership notice (the reviewer's proposed fix for s60). A new test in sdk-runner.test.ts checks this. (2) packages/core/src/engine/engine.test.ts: implement and review blocked-on-limit tests now assert the exact limitResumeNote("turn limit"). I added a helper that records exitSubtype "error_max_turns" on the failed step, as the real runner does, because the fake runner does not. New tests cover a blocked-on-error implement step (exact blockedResumeNote("crashed")) and a blocked verify step resumed after a limit. A new test covers an interrupted verify step with a dev server and one prior submission, asserting the prompt equals INTERRUPTED_NOTE, then devServerRestartedNote(url), then submissionsUsedNote(1). The first-fix test also asserts the fix prompt does not contain the interrupted note.
Verified: Not verified. An earlier run in this round failed: the stopped-by tests expected the limit note but received the generic blocked note. I fixed that by recording the exit subtype in the tests, and fixed the devServerRestartedNote import (it comes from ./prompt.js). One timeout in "starts a verify round after a review round when the cap leaves one" was seen while other worktrees were loading the machine. I have not confirmed it is only load. The re-run of engine.test.ts and sdk-runner.test.ts was still in progress when I stopped, and I have no result for it. The full `pnpm -r build && pnpm -r test` was not re-run after this round's edits.
Left: Read the result of the re-run (output goes to /tmp/t137.out, ending in "exit N"). Fix any failures, re-run through save_check so the log has an exit code, run `pnpm -r build && pnpm -r test`, and commit. A background vitest I started may still be running; check `ps` and stop it. The first-fix full prompt (AC 6) is still shown only by the existing round-2 fix test plus the new not-contain assertion. I added no test for the answered-question-then-block case (s64).

Round 3:
Changed: The engine and runner now use the same truthiness test for a resume session id. The edits are in engine.ts composePrompt (`if (resumeSessionId)`) and sdk-runner.ts buildPromptHeader, which already matched options.resume. An empty-string id is treated as a fresh session, with the full prompt and ownership notice. This round's commit also contains round 2's work, which had not been committed: the ownership notice is left out of resumed prompts (title line only), the stopped-by tests assert exact notes, and there are new tests for blocked-on-error implement, blocked verify and the interrupted verify with dev-server and submissions notes. Added a runner test for the empty-string id. The commit is 955d4c2.
Verified: `vitest run` on sdk-runner.test.ts and engine.test.ts exits 0. `pnpm -r build && pnpm -r test` exits 0 across all packages. Both logs were saved with exit codes. No live daemon run was done this round.
Left: Two vitest processes from the TASK-137-r1 path were still running when I finished. I could not stop them with pkill and did not confirm whether they are mine, so they may be leftovers from the earlier session and need stopping. The open items s66, s67 and s69 (how AC 3, AC 4 and AC 6 were demonstrated) are for the verify step. The round 2 first-fix test added only a not-contain assertion on the fix prompt. The case of a blocked step with an earlier answered question (s64) has no test.

Review: nothing blocked merging. The diff meets all seven acceptance criteria. Live evidence shows the resumed implement prompt is the 247-character title line plus interrupted note, against a 4700-character first prompt, and the round 3 fix lines up the truthiness checks in the engine and the runner. I found two minor points: the sendBack revision test no longer checks that the revision text reaches the plan session, and a resumed verify session gets no restatement of the new factory test run's result.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-2-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
