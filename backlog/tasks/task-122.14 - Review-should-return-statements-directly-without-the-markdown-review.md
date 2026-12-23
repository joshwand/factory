---
id: TASK-122.14
title: Review should return statements directly, without the markdown review
status: In Progress
assignee:
  - '@factory'
created_date: '2026-12-14T01:14:38Z'
updated_date: '2026-12-23T08:15:08Z'
labels:
  - engine
  - evidence
  - factory:implement
dependencies:
  - TASK-122.5
  - TASK-122.7
  - TASK-122.13
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 131000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The review writes every problem twice, in `problems` and in a markdown `review` that the fix step, the next reviewer and the task notes read. That prose repeats 70 to 75% of the structured entries, and in run 80 it held findings that never reached the Problems section (a hardcoded fallback in `api-routes.ts`). Verify and review also report the same decision separately with different wording and severity (run 80). By this step nothing but the task notes and the page still reads the prose. See 'How today's output maps' and build step 7 in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The review's output is a short summary plus a list of statements: problems, choices, verdicts and notes; it has no `review` markdown and no `blocking` flag
- [ ] #2 The review gets verify's choices with their ids and replies to one it agrees or disagrees with instead of restating it, so one choice shows once on the page
- [ ] #3 A disagreement with a verify result is a verdict on verify's verdict, shown under it on the page
- [ ] #4 The review prompt asks for a note for each of its jobs saying what it checked and found fine, and for a problem for every finding, so no finding is only in prose
- [ ] #5 Factory checks each statement separately and keeps the valid ones
- [ ] #6 The task notes for a review that blocks are built from its open red problems
- [ ] #7 The collapsed block of the evidence page no longer has a Review prose section; runs stored with a markdown review still display it
- [ ] #8 For one task run before and after this change in a scratch factoryd, every finding in the old review prose is found in a statement on the new page; the comparison is saved as evidence
- [ ] #9 Tests cover the output schema, a reply to a verify choice, a disagreement verdict and the task notes
- [ ] #10 Statements inspector (TASK-122.16) — Trace a Review attempt from the Verify choices and verdicts it received to its output statements. Follow a disagreement back to the original verdict and show how the result appears in Evidence. If the inspector is pending, expose and test the underlying data here. TASK-122.16 then owns the UI check.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 126 verification plan

### Implementation plan

## Findings that shape the plan

- The review's output is read in four places: `recordReviewStatements` (engine.ts ~2100) writes rows from it; `roundReview` (~918) feeds `reviewBlocks`, `startAutomaticFixRound`, the evidence step and `finalReview`; `formatReviewNotes` uses `summary`; and the evidence step quotes `review.review` into the task notes ("Final review:" in `formatEvidenceNotes`, evidence.ts ~369) and the collapsed "## Review" section (evidence.ts ~683, `ReviewStanding.markdown`). `merge.ts` uses only `blocking` and `summary`, and both are computed.
- The old shape is the marker for legacy behavior: a stored review with a `blocking` flag starts a fix round from the flag and the prose (engine ~960). Those branches must stay for stored runs.
- The page shows no verdict replies today. `effectiveStatuses` already lets a review or factory verdict that replies to verify's verdict override a pass, but nothing writes one that way: `reviewDisputeRows` replies to the should, so it is not shown under verify's verdict.
- A same-round verify choice is not an open thread, so `reviewVerdictRows` refuses an id for it, and the review restates it in its own `decisions`; `mergeDecisions` then merges the two by text.
- The SDK gets its JSON schema from `outputSchema`. A lenient `statements: unknown[]` would show the model no statement shape. Verify avoids this with the `submit_report` tool, which review does not have.
- `StatementInspector.tsx` and `GET /runs/:id/verify-trace` exist. There is no review trace.
- Many tests feed old-shaped review output through fake runners, and about 38 tests set `blocking`. Because the legacy reader stays, they keep passing, and only tests of the changed behavior move to the new shape.

## Steps, in order (each small and testable)

1. **Output schema** (`engine/review.ts`, new `engine/review-output.ts` modeled on `verify-output.ts`).
   - `reviewOutputSchema = { summary, statements: unknown[] }`.
   - A full discriminated union by `kind` for the model: `problem` (today's fields: title, severity, next, requirements, expected, actual, comments, proposedFix, checkAfterMerge, replaces), `choice` (text, severity, requirement, context, replaces), `verdict` (`on` id, `status`, `note`) and `note` (title, body).
   - `reviewOutputJsonSchema` is built from the union.
   - `parseReviewOutput(output)` checks each statement alone (format, `replaces` shape, a verdict with an empty `on`) and returns `{ accepted, rejected: [{index, kind, title, reason}] }`.
   - Keep `storedReviewReportSchema` for legacy and relax its `review` to optional.
   - `readReviewOutput(stored)` reads either shape. A stored output with `statements` is new; one with `review` or `blocking` is legacy. It returns the normalized `StoredReviewReport`-like view (problems, decisions, threadVerdicts, disputedPasses, notes, summary, optional legacy `review` and `blocking`) plus `rejected`. Engine readers move to it, as verify did with `readVerifyOutput`.
2. **Runner** (`runner/types.ts`, `sdk-runner.ts`): add optional `outputJsonSchema` to `SessionRunInput`. When set, `outputFormat.schema` uses it. Validation still uses `outputSchema`, which is lenient. Add a runner test.
3. **Prompt** (`engine/review.ts`):
   - Rewrite `REVIEW_JOBS_INSTRUCTION` and `REVIEW_REPORT_INSTRUCTION`. One `note` per job, naming the job and what was checked and found fine, including the CLAUDE.md and AGENTS.md job and the "no CLAUDE.md or AGENTS.md" case.
   - A `problem` for every finding, so nothing is only in prose.
   - Reply to verify's choice or verdict by its id with a `verdict` statement, and do not restate it.
   - To disagree with a verify pass, give a `verdict` with status `not met` on verify's verdict id. Use `agree` to agree with a verdict.
   - Drop the `review`, `threadVerdicts` and `disputedPasses` wording from `THREADS_REVIEW_INSTRUCTION` and `STATEMENTS_FILE_REVIEW_INSTRUCTION`.
   - Drop the "Shoulds you may dispute" list. Verify's statement lines already carry ids. Keep the guard that only task-item and plan-step shoulds can be disputed, now applied to the should that verify's verdict answers.
4. **Rows** (`engine/statements.ts`, `engine.ts` `recordReviewStatements`):
   - Classify each accepted verdict by what `on` points to.
     - Verify verdict from the newest attempt of the round: write a verdict row with `replyTo: [verify verdict ref]` and `about: [the should]`. Status is `agree` or `not met`; `not met` carries `data.dispute: true`. Keep the existing checks (the should is disputable and verify passed it). A second verdict on the same one is refused.
     - Verify choice from the same round: add the round's verify choice refs to `answerable` in `reviewVerdictRows`. `confirmed` means it stands and closes it; `partly addressed` and `not addressed` leave it open.
     - Listed or reopenable thread: unchanged.
     - Anything else: refused, with a reason.
   - Update `reviewDisputes` to find disagreement rows by `data.dispute` replying to verify's verdict ref (and still to the should, for stored rows).
   - Make `effectiveStatuses` ignore an `agree` verdict.
   - Write the review's notes as `note` rows.
   - Write each refused statement as a factory problem (yellow, no `next`, `data.rejected` holding position, kind and reason) by generalizing `rejectedStatementRows`. Also log it.
   - The unanswered-threads log keeps working.
5. **Engine reads** (`engine.ts`): `review()` sends `outputSchema: reviewOutputSchema` and `outputJsonSchema`. `roundReview` and `recordReviewStatements` use `readReviewOutput`. `reviewBlocks` still returns the stored flag for a legacy review and otherwise `openRedProblems(...) > 0`. `startAutomaticFixRound`'s legacy branch (flag plus prose) stays. `finalReview` and the evidence step's `ReviewStanding` get `summary`, `notes` and `openRed: [{ref, title, next}]` (from `openRedProblems` over `reviewStatements`), and `markdown` only for a legacy review.
6. **Task notes** (`evidence.ts` `formatEvidenceNotes`): when the review blocks, write "Final review:" followed by one line per open red problem (id, title, who acts next, from `openRed`). Fall back to the stored markdown only for a legacy review. `formatReviewNotes` is unchanged.
7. **Page** (`evidence.ts`, `evidence-from-rows.ts`, `evidence-page.ts`):
   - The collapsed "## Review" block shows the standing line, the review summary and the review's notes (as "Verify notes" does). It shows the prose only when a stored `markdown` exists.
   - Under a verify verdict's Coverage row (review cell) and under a choice in "Decisions the agent made", show the review's reply with its id and note: "Review disagrees (sN): ..." or "Review agrees (sN)".
   - A choice answered by the review appears once, since the review no longer writes its own copy.
   - `pageFromStatements` reads review notes and replies from the rows.
8. **Trace data for TASK-122.16** (`statements.ts`, `index.ts`, `api-routes.ts`):
   - `traceReviewAttempt(statements, round)` returns the verify statements and listed threads that reached the review, the statements it returned (and the refused ones, with reasons), and for each verdict its target, role, status, the should it disputes, the effective status it caused and where it shows on the page.
   - `GET /api/runs/:id/review-trace?round=N`, same validation as `verify-trace`.
   - The inspector UI is TASK-122.16's.
9. **Tests** (see the verification plan). Convert the engine tests that cover review behavior to the new shape through a small helper next to `submit-test-helper.ts`. Leave the legacy-shape tests as they are, as proof that old runs still read.
10. **Docs.**
    - `factory-design.md`: update the review-output description near line 972.
    - `run-statements.md`: update the status line, the "How today's output maps" row (the review prose is now removed), build step 7 (review half built, TASK-122.14), and add a "Build decisions (build step 7, review half, TASK-122.14)" section. It records the verdict statuses `agree` and `not met`, the reply to a same-round choice, the refusal problem, the runner `outputJsonSchema`, keeping the problem fields, and the rejected alternatives.
    - Check `_memory/basicTruths/systemArchitecture.md` and `repoStructure.md` (new `review-output.ts`, the review-trace endpoint) and update them or record that no change is needed.
11. Run the narrow tests after each step (`pnpm --filter @factory/core test review`, and so on), then `pnpm -r test` once at the end.

### Verification plan

### Approach

Unit tests carry most of the criteria. One live check drives the real review step in a scratch factoryd, using the `verify-factory` skill (Launch, Doctor, Drive, Cleanup) with `$S/seed-agent-task.sh plain`. The scratch project's review model is Haiku and each run is capped at $0.50.

### Criteria (numbers as in the task; none changed)

1. **Output is summary plus statements, no `review`, no `blocking`** (test). Schema tests for `reviewOutputSchema` and the full union:
   - Accepts the four kinds.
   - The JSON schema has no `review` or `blocking` property.
   - A legacy stored review (with `review` and `blocking`) still reads through `readReviewOutput`.
2. **Reply to a verify choice** (test). A round with a verify choice `sN` and a review verdict `on: sN, confirmed` stores a verdict that replies to `sN`. The page renders that choice once, with the review's reply under it, and `mergeDecisions` no longer needs a restated copy. Also test `partly addressed` and `not addressed`, which leave it open.
3. **Disagreement is a verdict on verify's verdict** (test). A review verdict `not met` on verify's pass verdict stores a row with `replyTo` equal to verify's verdict ref and `about` the should. The effective status becomes `not met` and cites it. `agree` leaves the status unchanged. Refused cases are tested: a verdict on a should verify did not pass, on an unlisted id, on a factory-only should, and a second verdict on the same one. The Coverage row shows "Review disagrees (sN)" under it.
4. **Prompt asks for a note per job and a problem per finding** (test, plus read). Assert on the prompt text: a note for each of the five jobs, a problem for every finding, reply by id and no restating. Read the final prompt once for wording.
5. **Each statement is checked separately** (test). A list with one bad statement (unknown kind, a missing title, a verdict on an unknown id) keeps the valid ones. The refused one is logged and appears as an information-only factory problem with its reason, carrying position and kind. A `replaces` the review may not use is refused alone.
6. **Task notes for a blocking review come from open red problems** (test). `formatEvidenceNotes` with `openRed` lists id, title and next. A review with a red problem addressed to the operator still counts as blocking. A legacy review still quotes its markdown. A non-blocking review adds no "Final review:" block.
7. **No Review prose section on the collapsed block** (test, plus observed). `renderEvidenceFromStatements` shows the standing line, summary and notes for a new review. A review stored with markdown still shows it (fixture `run-37` and a legacy engine test). Check the live page in the browser.
8. **Before and after on one task** (observed, about $0.5 to $1). Build the base commit in a temporary git worktree and launch a scratch factoryd from it, run the `plain` task through to awaiting-human, and save the old review output (`steps` output from `state.db`, read-only) and its page. Clean up, then repeat on this checkout. Compare: every finding in the old prose is matched by a problem, verdict or note on the new page. Save the comparison table as evidence. If the two runs raise different findings (model variance), use the old prose of the first run and rerun the new review on the same diff, which `plain` makes small. If the whole scratch review is empty (a trivial diff), say so.
9. **Tests exist** (test). The new tests above, listed by name in the report. `review.test.ts`, `review-output.test.ts`, `statements.test.ts`, `effective-status.test.ts`, `evidence.test.ts`, `evidence-from-rows.test.ts`, `engine.test.ts` (new-shape review through a fake runner, including blocking and notes) and `sdk-runner.test.ts` (the `outputJsonSchema` field).
10. **Statements inspector data** (test, plus observed). `traceReviewAttempt` is tested on rows from a fixture: verify statements that reached the review, the verdicts it returned, a disagreement traced back to verify's verdict and the should, and the effective status it caused. The `GET /api/runs/:id/review-trace` endpoint is tested like `verify-trace.test.ts` (bad round gives 400). In the scratch factoryd, `drive.py api /api/runs/<id>/review-trace` shows the response. TASK-122.16 owns the UI check; if its inspector is already present, a screenshot of Evidence is enough here.

### Definition of done

1. Read `systemArchitecture.md` and `repoStructure.md` against the diff and update or record why not (read).
2. Read the design diff in `run-statements.md` and `factory-design.md` against what was built (read).
3. Run the narrow tests per step, then `pnpm -r test` once at the end and paste its summary line into the task notes (test).

### Edge cases and nearby features to re-check

- A review with no problems (clean): notes only; the page and task notes show no "Final review:" block.
- Round 2 and later: the review's thread verdicts still close, reopen and replace through the same rows; the statements file instruction still works.
- Legacy runs: a run stored with a `blocking` flag still starts a fix round from it; a run with no should rows keeps the report-based page.
- Approve ticking, the merge message ("blocked merging" wording) and `reviewBlocks` for an `approved while open` problem.
- Fix source `review` (fix prompt lists problems, not prose); the send-back path.
- Verify's own half is unchanged (`verify-trace` test still passes).

### Live check cost

Check 8 costs about $0.5 to $1 in total (two `plain` runs at about $0.22 each, plus a possible review rerun); the other live calls are free. This is within the $2 allowance. Unit tests cost nothing.

### Evidence

Test output summary lines, the before and after comparison table, `review-trace` and task-notes text from the scratch run, and a cropped screenshot of the collapsed block and Coverage row (`drive.py snap ... --focus`, headless Playwright only).

### Scenarios

1. New review on a normal run
   - One-line spec: A review that returns summary and statements shows on the page with its notes and problems and no prose.
   - Steps:
     1. Run the plain task in a scratch factoryd through plan approval to awaiting-human.
     2. Read the stored review output and confirm it has summary and statements and no `review` or `blocking` field.
     3. Open the task page and expand the collapsed block: it shows the review summary and the review's notes, one per job, and no Review prose section.
     4. Check Problems: each finding in the review is a problem with its id.
2. Review replies to a verify choice
   - One-line spec: A choice verify raised shows once, with the review's answer under it.
   - Steps:
     1. Verify returns a choice and the review returns a verdict `confirmed` on its id.
     2. Read the stored rows: the review verdict replies to the verify choice and the review wrote no copy of the choice.
     3. Render the page: the choice appears once in Decisions, with the review's reply under it.
     4. Reply with `not addressed`: the choice stays open and is listed in the next round's prompt.
3. Review disagrees with verify's pass
   - One-line spec: A disagreement is a verdict on verify's verdict, shown under it, and the criterion reads not met.
   - Steps:
     1. Verify passes AC 2 and the review returns a verdict `not met` on verify's verdict id.
     2. Read the stored row: it replies to verify's verdict and is about AC 2's should.
     3. The Coverage row for AC 2 reads `not met` and shows 'Review disagrees' with the verdict id under it.
     4. Approve does not tick AC 2.
     5. A verdict `agree` on the same verify verdict leaves AC 2 as passed.
4. Review verdict on an unlisted or wrong target
   - One-line spec: A verdict that points at the wrong thing is refused alone and the rest are kept.
   - Steps:
     1. The review returns three statements: a good problem, a verdict on an id that does not exist and a verdict on a verify verdict that was not a pass.
     2. The problem is stored; the two verdicts are logged and refused.
     3. Each refused statement shows as an information-only factory problem with its reason, and does not start a fix round.
5. Blocking review writes task notes from problems
   - One-line spec: The notes quote the open red problems, not prose.
   - Steps:
     1. The review raises a red problem with next fix and a red problem with next operator.
     2. The review notes line says the review blocked merging and has the summary.
     3. The evidence notes list both problems with id, title and who acts next, and no review prose.
     4. An automatic fix round starts only for the problem addressed to fix.
6. Clean review
   - One-line spec: A review with only notes blocks nothing and adds nothing to the notes.
   - Steps:
     1. The review returns a summary and five notes and no problems.
     2. The standing line says nothing blocked; the evidence notes have no 'Final review:' block.
     3. The page shows no review problems.
7. Run stored with a markdown review
   - One-line spec: A run from before this change still shows its review prose and still behaves as before.
   - Steps:
     1. Open the evidence page of a stored legacy review (fixture or an old run).
     2. The collapsed block still shows the review prose and standing line.
     3. A stored review with `blocking: true` still starts a fix round from the flag and the prose.
8. Review trace data
   - One-line spec: The data for the statements inspector follows a disagreement back to verify's verdict.
   - Steps:
     1. Call GET /api/runs/<id>/review-trace?round=1 on a run with a disagreement: it lists the verify statements that reached the review, the review's returned statements and the refused ones.
     2. The disagreement entry names verify's verdict, the should and the effective status it caused.
     3. Call it with round=0: it answers 400 invalid-round.
     4. Call it on a run with no review: it answers with empty lists.
9. Before and after on one task
   - One-line spec: Every finding in the old review prose appears as a statement on the new page.
   - Steps:
     1. Run the plain task on a build of the base commit and save the old review output and page.
     2. Run the same task on this checkout and save the new review output and page.
     3. Match each finding of the old prose to a problem, verdict or note on the new page and save the table as evidence.
     4. Clean up both scratch instances and confirm the user's factoryd on port 4747 is unchanged.

### Expected methods

- AC 1: test
- AC 2: test
- AC 3: test
- AC 4: test
- AC 5: test
- AC 6: test
- AC 7: observed
- AC 8: observed
- AC 9: test
- AC 10: test
- DoD 1: read
- DoD 2: read
- DoD 3: test

<!-- factory:end run 126 plan -->
<!-- SECTION:PLAN:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-23T08:12:45Z

---

executor: factory
run: 126
plan: waiting for approval

---

author: factory
created: 2026-12-23T08:15:03Z

---

executor: factory
run: 126
plan: approved by web

---

author: factory
created: 2026-12-23T08:15:05Z

---

executor: factory 741d7bc-dirty
run: 126
starting: implement

---
<!-- COMMENTS:END -->
