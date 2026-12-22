---
id: TASK-137
title: resumed session should not repeat full prompt
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-22T05:56:00Z'
updated_date: '2026-12-22T08:58:44Z'
labels:
  - factory:claimed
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
- [ ] #1 A step resumed in its stored session after an interruption sends only the interrupted note as its prompt, for plan, implement, fix and verify steps
- [ ] #2 A step or review resumed after a block sends only the 'Your previous run of this step was stopped by ...' note as its prompt
- [ ] #3 A resumed step with no stored session id still sends the full prompt followed by the note
- [ ] #4 Prompts sent after an operator reply are unchanged (reply text only, or interrupted note plus reply)
- [ ] #5 A resumed verify step still receives the dev-server-restarted and submissions-used notes after the resume note
- [ ] #6 The first fix step of a round still sends the full fix prompt
- [ ] #7 A live run interrupted by a daemon restart resumes with only the interrupted note as the stored prompt and still completes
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
<!-- COMMENTS:END -->
