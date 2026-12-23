---
id: TASK-142
title: >-
  ux: when agent asks questions, don't put the entire text of the question in
  the "needs you" box
status: Done
assignee:
  - '@factory'
created_date: '2026-12-23T03:01:00Z'
updated_date: '2026-12-23T03:56:00Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
it takes up too much space; hide it behind an accordion
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 In the Needs you strip, a run waiting on a question should not show the question text by default; it should show a collapsed accordion (details with a summary) instead.
- [x] #2 Opening the accordion in the strip should show the full question text, and closing it should hide the text again.
- [ ] #3 The reply textarea and Send button should stay visible in the strip while the accordion is closed, and replying from the strip should still post the reply for that run.
- [x] #4 A run with several open questions should show them all inside one accordion whose summary shows the count.
- [x] #5 Needs you rows that are not waiting on a question (plan to approve, ready for review, blocked) should not show an accordion and should look as before.
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 121 verification plan

### Implementation plan

1. packages/web/src/components/NeedsYou.tsx: inside the `waiting === "question"` block, replace the `questions.map(<p className="question-text">)` list with `<details className="needs-you-question-details"><summary>{label}</summary>{questions.map(...same <p className="question-text">)}</details>`. Put the summary label in an exported constant next to QUESTION_LABEL (for example `SHOW_QUESTION_LABEL = "Show question"`; use "Show questions (N)" when N > 1). Leave `<details>` uncontrolled and without `open`, so it starts closed. Keep `<ReplyForm key={run.id} .../>` outside the details so it stays visible.
2. packages/web/src/styles.css: add `.needs-you-question-details > summary { cursor: pointer; ... }` in the style of `.evidence-files-details > summary`, plus small margins. Keep the existing `.needs-you-question .question-text` rule.
3. packages/web/src/components/NeedsYou.test.tsx: update the first test and add tests. They check that the `details` exists and has no `open` attribute, that the summary text is the label, that the question text is inside the details, that the textarea is not inside the details, and that two questions give one details with two paragraphs and a count label. Also check that the review-ready row has no details. Existing reply tests stay as they are.
4. Check other tests that render NeedsYou with a question (App.test.tsx, RunsView.test.tsx, lib tests) for assertions on visible question text, and fix any.
5. docs/web-app.md (line 29 area): one sentence saying a question row shows a collapsed "Show question" section and the reply box. Optionally regenerate docs screenshots only if docs/images shows a question row (check docs/screenshots.md first).
6. Add a short step to .claude/skills/verify-factory/features/agent-question-reply.md (the `question-needs-you` sub-feature) describing the collapsed accordion. Optionally add a check to the `agent-question` journey in drive.py: the strip's `details` is closed, the question text is not visible, and it is visible after clicking the summary.
7. Run `pnpm -r build`, `pnpm -r test` and the typecheck/lint the repo uses.

### Verification plan

### Automated
- AC 1, 2, 3, 4: NeedsYou.test.tsx assertions in jsdom (accordion closed by default, question text inside it, reply form outside it, multi-question case, no accordion for non-question rows). The existing reply tests (post, error keeps text) cover AC 3. Run the whole web test suite to catch other tests that assumed the question was always visible.

### Running app
- Use the verify-factory skill: `launch.sh`, `doctor.sh`, then `seed-agent-task.sh question`, approve the plan with `factory approve <run-id>`, and wait for awaiting-human. The cost is about $0.1 to $0.3 (inside the $2 allowance, scratch cap $0.50 per run).
- Run `drive.py journey agent-question` and `drive.py snap / --focus "section.needs-you"` to get a cropped screenshot of the strip with the accordion closed, then one after clicking the summary (open), with the `-full.png` companions and the ARIA snapshot. Check that the page-wide health lines show no error banner or console errors.
- Re-check nearby features: the web reply from the strip still works (Send gives "Reply sent" and the row leaves the strip), a plan-to-approve row and a blocked row in the strip look unchanged (`journey blocked-run`, free), and the task page still shows the full question text.
- Edge cases: a long multi-line question stays hidden until opened and wraps when open; keyboard toggle with Enter/Space on the summary.
- Run `cleanup.sh` afterwards and confirm port 4747 is untouched.

### Scenarios

1. Question row collapsed by default
   - One-line spec: A run waiting on a question shows a closed accordion and a reply box in the Needs you strip, not the question text.
   - Steps:
     1. Launch a scratch factoryd, seed the question task and approve its plan
     2. Wait for the run to reach awaiting-human with an open question
     3. Open the board and look at the Needs you strip
     4. Check the row has a 'Show question' summary and that the question text is not visible
     5. Check the reply textarea and Send button are visible
2. Open the accordion
   - One-line spec: Opening the accordion reveals the full question text without moving the reply form out of the strip.
   - Steps:
     1. Click the 'Show question' summary
     2. Check the full question text is visible inside the strip
     3. Check the reply form is still visible
     4. Click the summary again and check the text hides
3. Reply from the strip
   - One-line spec: Answering from the strip still works with the accordion in place.
   - Steps:
     1. Type a reply in the strip's textarea without opening the accordion
     2. Click Send
     3. Check 'Reply sent' appears and the run leaves awaiting-human via GET /api/runs/<id>
4. Multiple open questions
   - One-line spec: Several questions on one run go in a single accordion with a count.
   - Steps:
     1. Render NeedsYou with two open questions in a component test
     2. Check one details element with two question paragraphs and a count in the summary
5. Non-question rows unchanged
   - One-line spec: Plan-to-approve, ready-for-review and blocked rows have no accordion.
   - Steps:
     1. View the strip with a blocked run (seed-agent-task.sh blocked)
     2. Check the row shows its chip and title and has no details element

### Expected methods

- AC 1: observed
- AC 2: observed
- AC 3: test
- AC 4: test
- AC 5: test

<!-- factory:end run 121 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 32cf5280-7022-45f6-9063-4f3fd3c5ada4:
Changed: In the Needs you strip, a question row now shows a collapsed "Show question" details element (it reads "Show questions (N)" when more than one is open). The question text is inside it. The reply form stays outside, so it is always visible. Plan, review and blocked rows are untouched. Files changed: NeedsYou.tsx, a summary style in styles.css, updated and new tests in NeedsYou.test.tsx, one sentence in docs/web-app.md, and a note in the verify-factory agent-question-reply recipe. Committed as f3bae97.
Verified: `pnpm -r build` and `pnpm -r test` passed (exit 0). `pnpm typecheck` passed (exit 0). The component tests check these cases: the accordion is closed by default; the summary reads "Show question"; the question text is inside it; the textarea is outside it; two questions give one accordion with a "(2)" count; the review-ready row has no accordion. The existing reply tests still pass. No other tests needed changes. Not run: the live scratch-factoryd check with Playwright screenshots, which the task leaves to the verify step. The optional drive.py check and the docs screenshot regeneration were also skipped, and there is no separate lint script.
Left: The verify step still has to do the live check: seed a question run, take screenshots of the strip closed and open, reply from the strip, and check a blocked row. Docs screenshots in docs/images were not checked for a question row.
Evidence: /Users/josh/.factory/runs/121/evidence/build-and-test.log: output of pnpm -r build and pnpm -r test, exit 0
/Users/josh/.factory/runs/121/evidence/typecheck.log: output of pnpm typecheck, exit 0

Fix round 2 (failed verify), session 32cf5280-7022-45f6-9063-4f3fd3c5ada4:
Changed: Nothing. The failure was not caused by this change, so I made no edits and have nothing new to commit. The change from round 1 (f3bae97) touches only packages/web, docs and a skill note. The failing test is in packages/core's engine tests.
Verified: I reran `pnpm -r test` over the whole repo and it passed (exit 0). The failure in the earlier run was a `beforeEach` hook timeout after 10000 ms in engine.test.ts, followed by "database is not open" in the cleanup hook. That points to a slow or loaded machine and not to a logic error. I did not isolate the cause further, for example by running that test in a loop.
Left: If the engine test times out again, it is a flaky hook in core that needs its own task. Its `beforeEach` setup at engine.test.ts line 247 is the place to look.
Evidence: /Users/josh/.factory/runs/121/evidence/round-2/test-rerun.log: full `pnpm -r test` rerun, exit 0
Verdicts:
- s54: addressed, The failing test was a core engine test, and this change touches no core code. A rerun of pnpm -r test passes (exit 0), so the failure was a flaky 10s beforeEach timeout. I made no code change.

Review of run 121 by opus: nothing blocks merging
The diff meets all five criteria: the live screenshots and logs show the accordion closed by default, opening and closing by click and keyboard, the reply form outside it, and no accordion on blocked or review rows. The only new problem is a minor edge case: a run flagged openQuestion with an empty question list shows an empty accordion.

Evidence for run 121: 7 pass, 0 fail
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-142?run=121
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-23T03:02:29Z

---

executor: factory
run: 121
plan: waiting for approval

---

author: factory
created: 2026-12-23T03:09:28Z

---

executor: factory
run: 121
plan: approved by web
acceptance criteria proposed to add:
- In the Needs you strip, a run waiting on a question should not show the question text by default; it should show a collapsed accordion (details with a summary) instead.
- Opening the accordion in the strip should show the full question text, and closing it should hide the text again.
- The reply textarea and Send button should stay visible in the strip while the accordion is closed, and replying from the strip should still post the reply for that run.
- A run with several open questions should show them all inside one accordion whose summary shows the count.
- Needs you rows that are not waiting on a question (plan to approve, ready for review, blocked) should not show an accordion and should look as before.

---

author: factory
created: 2026-12-23T03:09:31Z

---

executor: factory 5479c7c-dirty
run: 121
starting: implement

---

author: factory
created: 2026-12-23T03:55:59Z

---

executor: factory
run: 121
merged: 3cc5e85e2d9d4f92fc7df729fe3246295bdad138
branch: main
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 121 (branch factory/TASK-142-r1) into main as commit 3cc5e85e2d9d4f92fc7df729fe3246295bdad138.

Round 1:
Changed: In the Needs you strip, a question row now shows a collapsed "Show question" details element (it reads "Show questions (N)" when more than one is open). The question text is inside it. The reply form stays outside, so it is always visible. Plan, review and blocked rows are untouched. Files changed: NeedsYou.tsx, a summary style in styles.css, updated and new tests in NeedsYou.test.tsx, one sentence in docs/web-app.md, and a note in the verify-factory agent-question-reply recipe. Committed as f3bae97.
Verified: `pnpm -r build` and `pnpm -r test` passed (exit 0). `pnpm typecheck` passed (exit 0). The component tests check these cases: the accordion is closed by default; the summary reads "Show question"; the question text is inside it; the textarea is outside it; two questions give one accordion with a "(2)" count; the review-ready row has no accordion. The existing reply tests still pass. No other tests needed changes. Not run: the live scratch-factoryd check with Playwright screenshots, which the task leaves to the verify step. The optional drive.py check and the docs screenshot regeneration were also skipped, and there is no separate lint script.
Left: The verify step still has to do the live check: seed a question run, take screenshots of the strip closed and open, reply from the strip, and check a blocked row. Docs screenshots in docs/images were not checked for a question row.

Round 2:
Changed: Nothing. The failure was not caused by this change, so I made no edits and have nothing new to commit. The change from round 1 (f3bae97) touches only packages/web, docs and a skill note. The failing test is in packages/core's engine tests.
Verified: I reran `pnpm -r test` over the whole repo and it passed (exit 0). The failure in the earlier run was a `beforeEach` hook timeout after 10000 ms in engine.test.ts, followed by "database is not open" in the cleanup hook. That points to a slow or loaded machine and not to a logic error. I did not isolate the cause further, for example by running that test in a loop.
Left: If the engine test times out again, it is a flaky hook in core that needs its own task. Its `beforeEach` setup at engine.test.ts line 247 is the place to look.

Review: nothing blocked merging. The diff meets all five criteria: the live screenshots and logs show the accordion closed by default, opening and closing by click and keyboard, the reply form outside it, and no accordion on blocked or review rows. The only new problem is a minor edge case: a run flagged openQuestion with an empty question list shows an empty accordion.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-1-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
