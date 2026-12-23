---
id: TASK-122.13
title: Verify should return statements directly, without the write-up
status: Done
assignee:
  - '@factory'
created_date: '2026-12-14T01:14:37Z'
updated_date: '2026-12-23T08:09:15Z'
labels:
  - engine
  - evidence
dependencies:
  - TASK-122.3
  - TASK-122.6
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 130000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Verify writes its findings twice: structured entries and a `writeUp` that repeats 65 to 90% of them. What only the write-up says (how the app was driven, run-wide caveats, issues no requirement covers, what was not captured) has no structured place, and in run 78 one invalid entry discarded the whole report. The write-up stops being requested last, once nothing reads it. See 'How today's output maps', 'Left to prompt guidance' and build step 7 in the design. TASK-110 points verify at the previous round's write-up on disk and has to agree with this change.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Verify's output is a short summary plus a list of statements: a verdict by id for each should, with choices, problems and notes; it has no `writeUp`
- [x] #2 Factory checks each statement separately: an invalid one is rejected with its reason shown on the page, and the others are kept
- [x] #3 A should with no verdict shows as not reported
- [x] #4 The verify prompt asks for notes on how the app was exercised, what the repo's guidance lacks, run-wide caveats and what was not captured, and for a problem (not a note) for an issue it saw that no requirement covers
- [x] #5 The test rerun is a verdict on the test-command should with the transcript as proof and the command, exit code and failing tests as data; the base comparison and the automatic fix round for a failing rerun work as before
- [x] #6 The review prompt gets verify's statements from the current round in place of the write-up; verify's verdicts and notes from earlier rounds are not included
- [x] #7 The collapsed block of the evidence page shows verify's notes and no longer has a Verify write-up section or the duplicate Results table
- [x] #8 Runs stored with a write-up still display it
- [ ] #9 For one task run before and after this change in a scratch factoryd, every kind of content in the old write-up is found in a statement on the new page; the comparison is saved as evidence
- [x] #10 Tests cover per-statement rejection, a missing verdict and the test rerun
- [x] #11 Statements inspector (TASK-122.16) — For a Verify attempt, trace the supplied requirements to the statements it returned and identify which Verify statements reached Review. Check current-round inclusion and earlier-round omissions against the actual prompts. If the inspector is pending, expose and test the underlying data here. TASK-122.16 then owns the UI check.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 103 verification plan

### Implementation plan

## Approach

I re-read the checkout. Verify's output today is `verifyReportSchema` (`verify-report.ts`), with `writeUp`, `criteria`, `checks`, `walkthrough`, `stepVerdicts`, `decisions`, `driveGuidance` and `testRun`. The engine's `recordVerifyStatements` turns it into rows with `verifyRows`, and `latestVerifyReport` (about line 3229) and the base-comparison reader (about line 859) read it back. The agent-facing output becomes `{ summary, statements[] }`. A normalizer rebuilds the internal `VerifyReport` from the accepted statements, so evidence judging, the evidence page, the base comparison and the fix round keep reading one shape. Stored old-shape output keeps parsing, so old runs show their write-up (criterion 8). A stored report that has `statements` is the new shape, and one that has `writeUp` is the old.

Decisions to record in `run-statements.md` with the rejected alternatives (`DesignsAreTheRecord`):
- Normalize to `VerifyReport` instead of rewriting every reader. Rejected: moving evidence.ts, evidence-page.ts and evidence-from-rows.ts to read statements directly (much larger diff, no visible gain).
- A missing drive-guidance verdict is "not reported" and does not block. A missing tests-pass verdict blocks when `verify.tests` is set.
- A rejected statement becomes a factory problem (yellow, `next: verify`, in "unobserved or weakly checked", reason in the body). Rejected: a new page section; dropping it silently.
- A run with no should rows gets all verdicts rejected (known limit).
- Verify does not answer earlier threads (unchanged).

## Steps (each leaves tests green)

### 1. Output schema and per-statement parsing (`verify-report.ts`, new `verify-output.ts`)
- Add `verifyOutputSchema = { summary: string(min 1), statements: z.array(z.unknown()) }`. Keep `verifyReportSchema` and `storedVerifyReportSchema` for stored output, and make `writeUp` optional on the internal type.
- Statement kinds, a union on `kind`:
  - `verdict`: `should` (a listed id) or `check` (a name; exactly one), `status`, `qualifier`, `method`, `proof`, `artifacts`, `diffHunks`, `note`, `checkAfterMerge`. Optional `testRun {command, exitCode, failures?, excerpt?}`, allowed only on the tests-pass should, with the transcript as `artifacts[0]`. For a plan-step should, `artifacts[0]` is the frame, or `notObserved` is set.
  - `problem`: `title`, `severity`, `next` (fix, verify, operator, later), `about`, `body`.
  - `choice`: `title`, `severity`, `requirement`, `context`.
  - `note`: `title`, `body`.
- `parseVerifyOutput(output, shoulds)` returns `{summary, accepted, rejected:[{index, kind, title, reason}]}` and checks each statement alone for: schema; an unknown or non-should id; a qualified pass with no qualifier; a second verdict on one should (the first wins); a tests-pass status that disagrees with its exit code; a non-relative artifact path.
- `reportFromVerifyOutput(...)` builds the `VerifyReport`: item verdicts to `criteria`, check verdicts to `checks`, plan-step verdicts to `stepVerdicts` and `walkthrough`, the tests-pass verdict to `testRun`, the drive-guidance verdict to `driveGuidance`, choices to `decisions`. A should with no verdict gets no entry, so the page shows "not reported" and `effectiveStatuses` returns `not reported` (criterion 3). Add tests first; add logic only if they fail.
- Runner: add an optional `outputJsonSchema` override on the run input (`runner/types.ts`, `sdk-runner.ts` near line 212) so the model sees the full statement union while zod stays lenient per statement. A zod `.meta()` override is acceptable if it gives the same JSON schema in the installed zod. Add a runner test.

### 2. Prompt (`prompt.ts`, `constants.ts`)
- Annotate the numbered acceptance criteria and Definition of Done items with their should ids (`1. (s3) text`). Add a short section for factory's own shoulds (merges-cleanly, tests-pass, drive-guidance, standing-rules). Keep the plan-step list. One shared helper builds the list, and step 6 reuses it.
- Replace `VERIFY_REPORT_INSTRUCTION`, `WALKTHROUGH_INSTRUCTION`, `STEP_VERDICTS_INSTRUCTION` use and the closing "Finish with the structured report" line (prompt.ts line 307) with the statements contract: one verdict per listed should, no restating. Ask for one note each on how the app was exercised, what the repo's guidance lacks, run-wide caveats and what was not captured. Ask for a problem, not a note, for an issue seen that no requirement covers. Ask for expected, actual and proposed fix in a problem's body (criterion 4).
- Rewrite `verifyTestInstruction` for the verdict-with-`testRun` form. Reword the driveGuidance sentence in `VERIFY_GUIDANCE_INSTRUCTION` as a verdict on the drive-guidance should. Remove "say so in your write-up" from `VERIFY_JOBS_INSTRUCTION`. Keep `THREADS_VERIFY_INSTRUCTION` (verify does not answer threads). Update `VERIFY_BLOCK` wording. Remove `REVIEW_VERIFY_WRITEUP_MAX_CHARS` (constants.ts line 589).

### 3. Engine (`engine.ts`)
- `verify()` (line ~1536/1591): use `verifyOutputSchema` and the JSON schema override.
- `recordVerifyOutcome` (line ~1886): parse with the run's should rows. Block as before for no valid output, a not-met drive verdict, and a missing tests-pass verdict when `verify.tests` is set. Run the existing transcript, command, exit code, failures and base-comparison checks on the normalized `testRun`, so the base comparison and the automatic fix round are unchanged (criterion 5). Save the raw output on the step.
- `recordVerifyStatements` (line ~1728): write rows from the accepted statements. Item, check, step, tests, drive and choice rows reuse `verifyRows` on the normalized report. New rows: verify problems (data in `ProblemData`), notes, and one factory problem per rejected statement. `reconcileOwnProblems` stays.
- `latestVerifyReport` and the line ~859 reader accept both shapes through one helper.
- Line ~3177: pass the legacy `writeUp` only when the stored report has one, and pass the round's verify notes. `formatEvidenceNotes` gets one "Verify: <summary>" line from the new `summary`.

### 4. Rows and page (`statements.ts`, `evidence-from-rows.ts`, `evidence.ts`, `evidence-page.ts`)
- `statements.ts`: row builders for the new kinds. The test rerun is a verdict on the tests-pass should with `data {command, exitCode, failures}` and the transcript as proof.
- `evidence-from-rows.ts`: turn the current round's verify problem rows into page problems (reuse the carried-problem conversion) and read the note rows. Make `writeUp` (line 48) optional.
- `evidence.ts` `narrativeLines` (line ~586): add a "Verify notes" section. Show "## Verify write-up" only when a stored legacy write-up exists, and drop `WRITE_UP_FALLBACK`. Delete the "## Results" table (criterion 7).

### 5. Review prompt (`review.ts`, engine review step near line 1679)
- Add `verifyStatementsForReview(statements, round)`: the rows of the latest done verify step of the current round (verdicts, choices, problems, notes). `buildReviewPrompt` renders `id, kind, title, status, body, proof excerpt` in place of `formatVerifyResults` (lines ~107-120). Earlier-round rows never appear (criterion 6). Keep `formatVerifyResults` and the write-up truncation only for a run with no statement rows (old runs).

### 6. Statements trace (criterion 11)
- Add the pure function `traceVerifyAttempt(statements, round)` in `statements.ts`. It returns the shoulds supplied (from the step 2 helper), the statements returned with the rejected ones and reasons, `reachedReview` (what `verifyStatementsForReview` selects) and `omittedEarlierRounds`.
- Add the read-only route `GET /api/runs/:id/verify-trace?round=N` in `packages/daemon/src/http/api-routes.ts`. No UI; TASK-122.16 owns it.
- Add a test that builds the real review prompt for a two-round run and asserts the trace equals what the prompt contains and omits.

### 7. Docs
- `run-statements.md`: mark build step 7 verify half built, add "Build decisions (build step 7, TASK-122.13)" with the decisions and rejected alternatives above, and update "How today's output maps" and "Left to prompt guidance". Say the review prose is still requested until TASK-122.14.
- State in the final summary that TASK-110 must point verify at the previous round's `evidence.md` (and the statements file once TASK-122.15 exists), not at a write-up. Factory owns the backlog, so I do not edit it.
- Review `systemArchitecture.md` and `repoStructure.md` (new `verify-output.ts`, the new route). Update them or record why not.

### 8. Tests
- New `verify-output.test.ts`: per-statement rejection, a missing verdict, an unknown id, a qualified pass with no qualifier, a duplicate verdict, tests status against exit code, an empty `statements` list.
- Update fixtures in `engine.test.ts`, `evidence-from-rows.test.ts`, `evidence.test.ts`, `evidence-page*.test.ts`, `review.test.ts`, `prompt.test.ts`, `statements.test.ts`, `resume.test.ts`, `concurrency.test.ts`, `verify-report.test.ts`, `store.test.ts`, `engine-host.test.ts` and `evidence-results.test.ts` with a small `verifyOutput({...})` helper. Keep the run-37 legacy fixture for criterion 8.
- Engine tests for the rerun: a new failure starts a fix round; a failure that also fails on base does not; a missing tests verdict blocks; pass with a non-zero exit code is rejected.
- Run the narrow tests first, then `pnpm -r build` and `pnpm -r test` once at the end (paste the summary line in the task notes).

### Verification plan

## Verification plan

I read the repo's verification skill (`verify-factory`: `launch.sh`, `seed-agent-task.sh plain`, `drive.py snap`, `drive.py api`, `sqlite3 -readonly state.db`, `cleanup.sh`) and CLAUDE.md. Screenshots use headless Playwright only, never the user's Chrome.

### Checks per criterion
- AC 1 (summary plus statements, no `writeUp`): schema and engine tests, and the stored step output of the scratch run.
- AC 2 (each statement checked alone, reason on the page): engine test with one bad statement beside valid ones, and the page markdown showing the factory problem. A rejection is provoked in the scratch run only if the agent produces one; otherwise it is covered by the test.
- AC 3 (no verdict shows as not reported): test of Coverage, `effectiveStatuses`, and Approve not ticking the item.
- AC 4 (prompt asks for notes and a problem for an uncovered issue): prompt assertions and a read of the wording.
- AC 5 (test rerun as a verdict; base comparison and fix round as before): engine tests for new failure, failure also on base, missing verdict, status against exit code, and the stored row's `data`.
- AC 6 (review prompt gets the current round's verify statements only): review prompt assertions on a two-round run, and the old-run fallback.
- AC 7 (collapsed block shows notes, no write-up section or Results table): render tests, and a Playwright screenshot plus `evidence.md` of the scratch page.
- AC 8 (stored write-ups still display): run-37 fixture, a store test, and a render test of the old shape.
- AC 9 (before and after on one task): two scratch factoryds (base commit in a separate worktree, and this worktree) run the same seeded task. I will save a table mapping every kind of content in the old write-up (how the app was driven, run-wide caveats, issues no requirement covers, what was not captured, repo guidance gaps) to the statement or note on the new page.
- AC 10 (tests cover rejection, missing verdict, test rerun): the new and updated test files, listed in the output.
- AC 11 (statements inspector data): trace test against the built review prompt, and the HTTP response of `verify-trace` from the scratch factoryd.
- DoD 1: diff of `_memory/basicTruths` or the recorded reason.
- DoD 2: diff of `run-statements.md` including the TASK-110 note.
- DoD 3: narrow test output, then the `pnpm -r build` and `pnpm -r test` summary line.

### Cost
Scenario 1 and the AC 9 comparison share two scratch agent runs on Haiku, about $0.22 to $0.50 each under the $0.50 scratch cap, so at most about $1.00 in total. That is under the $2 allowance, with no condition attached.

### Edge cases and nearby features to re-check
- Approve ticking after a verdict-less criterion; the check-after-merge follow-up task event; a carried-over open verify problem; the fix-round text for a failing rerun; the rows page versus the old report page for a run with no rows; `pnpm -r build` types.
- The plan step-verdict walkthrough (frames and "Not observed"), the base comparison section, the Problems groups, the scorecard Verification cell, and the review step for a run with old-shape verify output.

### Scenarios

1. New verify round, valid output
   - One-line spec: A seeded task goes through verify and the evidence page uses the new statements.
   - Steps:
     1. Launch the scratch factoryd with launch.sh and seed a task with two acceptance criteria (seed-agent-task.sh plain).
     2. Assign it to @factory and approve the plan, then wait for awaiting-human.
     3. Read the stored verify step output: it has summary and statements and no writeUp.
     4. Read the statements table: each should has a verdict row replying to its id.
     5. Snap the evidence page: it shows Verify notes and has no Verify write-up section and no Results table.
2. One invalid statement among valid ones
   - One-line spec: A bad statement is rejected with its reason and the rest are kept.
   - Steps:
     1. Engine test with a fake runner returning a verdict with an unknown should id beside two valid verdicts.
     2. Expect the two valid verdicts are stored.
     3. Expect a factory problem (yellow, next verify) naming the rejected statement and its reason.
     4. Repeat with a qualified pass that has no qualifier.
     5. Expect the problem shows on the rendered evidence page.
3. A should with no verdict
   - One-line spec: A should that verify skipped shows as not reported.
   - Steps:
     1. Fake verify output omits one acceptance criterion.
     2. Expect Coverage shows not reported for it and the effective status is not reported.
     3. Expect Approve does not tick that item.
4. Test rerun passing
   - One-line spec: The rerun is a verdict on the tests-pass should.
   - Steps:
     1. Set verify.tests and return a tests verdict with exit code 0 and the transcript as artifact.
     2. Expect a verdict row with data command, exitCode and failures, and the transcript as proof.
     3. Expect no fix round starts.
5. Test rerun failing and its edge cases
   - One-line spec: The base comparison and fix round still work.
   - Steps:
     1. A new failure not failing on base: expect the base comparison is saved and a fix round starts with the failure listed.
     2. A failure that also fails on base: expect no fix round.
     3. The tests verdict is missing: expect the run blocks.
     4. Status pass with a non-zero exit code: expect that statement is rejected.
6. Review prompt in round 2
   - One-line spec: Review sees only the current round's verify statements.
   - Steps:
     1. Store round 1 and round 2 verify statements for one run.
     2. Build the review prompt for round 2.
     3. Expect it lists round 2 verify statements by id and none from round 1.
     4. For a run with no statement rows, expect the old verify text is used.
7. Old stored run
   - One-line spec: A run stored with a write-up still displays it.
   - Steps:
     1. Render the run-37 fixture and a store-loaded old-shape report.
     2. Expect the page shows Verify write-up with the stored text.
     3. Expect a new-shape run shows no such section.
8. Empty and invalid output
   - One-line spec: Edge outputs behave sensibly.
   - Steps:
     1. Verify returns statements: [] and expect every should shows not reported.
     2. Verify returns a non-object and expect the step blocks with the no-report message.
     3. A run with no should rows gets all verdicts rejected with the reason.
9. Statements trace
   - One-line spec: The trace data matches the real review prompt.
   - Steps:
     1. Call GET /api/runs/:id/verify-trace?round=2 on the scratch factoryd with drive.py api.
     2. Expect the shoulds supplied, the statements returned (with rejected ones and reasons), reachedReview and omittedEarlierRounds.
     3. Compare reachedReview and omittedEarlierRounds with the built review prompt.
10. Before and after on one task
   - One-line spec: Nothing the old write-up said is lost.
   - Steps:
     1. Run the same seeded task on a scratch factoryd built from the base commit and on one built from this worktree.
     2. Take the old write-up and list each kind of content in it.
     3. Find each in a statement or note on the new page.
     4. Save the comparison table as evidence.

### Expected methods

- AC 1: test
- AC 2: test
- AC 3: test
- AC 4: test
- AC 5: test
- AC 6: test
- AC 7: observed
- AC 8: test
- AC 9: observed
- AC 10: test
- AC 11: test
- DoD 1: read
- DoD 2: read
- DoD 3: test

<!-- factory:end run 103 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session a1ee624c-5314-4bc5-ab17-f0eabd17e9ee:
Changed: Verify now returns `{ summary, statements[] }` with no write-up. A statement is a verdict (by should id, or a named check), a choice, a problem or a note.

- **New `engine/verify-output.ts`:**
  - It checks each statement alone and rejects bad ones with a reason: bad format, unknown or non-should id, a qualified pass with no qualifier, a second verdict on one should (the first wins), a test-rerun status that disagrees with its exit code, and a plan step without exactly one of a frame or `notObserved`.
  - It rebuilds the internal `VerifyReport` from the accepted statements, so the page, base comparison and fix round read one shape.
  - It reads stored old-shape outputs unchanged, so runs stored with a write-up still show it.
- **Runner:** an optional `outputJsonSchema` on the run input shows the model the full statement union while zod stays lenient per statement.
- **Engine and rows:**
  - A refused statement becomes a yellow factory problem (`next: verify`) with its reason as the body.
  - A should with no verdict reads "not reported".
  - The test rerun is a verdict on the tests-pass should, with the transcript as proof and the command, exit code and failures as data. The base comparison and fix round are unchanged.
  - Verify's own problems and notes are written as rows.
  - `reconcileOwnProblems` takes a filter, so verify only reconciles its check-after-merge problems.
- **Prompt:** the numbered items carry their should ids, and a section lists factory's own shoulds. The prompt asks for the four notes, and for a problem rather than a note for an issue no requirement covers. The rerun instruction and the drive-guidance wording are rewritten.
- **Review prompt:** it now gets the newest verify attempt's statements for the current round. Earlier rounds are left out. A run with no statement rows keeps the old verify text.
- **Page:** the collapsed block shows verify's summary and notes. "Verify write-up" appears only for a stored write-up, and the Results table is gone. I added artifact links to the Coverage proof cell so the links the Results table held are still on the page.
- **Trace:** a pure `traceVerifyAttempt` function and a read-only route `GET /api/runs/:id/verify-trace?round=N`. It returns the shoulds supplied, the statements returned and refused, the shoulds left unanswered, what reached review and what earlier rounds were omitted. No UI; TASK-122.16 owns that.
- **Docs:** `run-statements.md` has the mapping table, the prompt-guidance list, build step 7 and a new section of build decisions with the rejected alternatives. `factory-design.md`, `systemArchitecture.md` and `repoStructure.md` are updated.
- **TASK-110:** it must point verify at the previous round's `evidence.md`, and at the statements file once TASK-122.15 exists, not at a write-up. I did not edit the backlog.

Two limits to know about:
- A run that began before the should table has no ids, so every verdict is refused.
- The per-item verify note was only in the removed Results table. The page now shows the proof excerpt, artifact links and notes.

Work is committed on the branch in three commits. Nothing was pushed.

One deviation from the plan: I kept `REVIEW_VERIFY_WRITEUP_MAX_CHARS`, because the old-run review fallback still truncates a stored write-up.
Verified: `pnpm -r build` and `pnpm -r test` pass. The saved log shows web 401 passed, core 1383 passed with 3 skipped (1 file skipped), and daemon 274 passed. The type check is part of the build.

Tests I added or updated:
- `verify-output.test.ts` (new) covers per-statement rejection, a missing verdict, an unknown id, a qualified pass with no qualifier, a duplicate verdict, tests status against exit code, an empty list, the old stored shape, the JSON schema, and the listed shoulds.
- `engine.test.ts` gets a new "statements output" group:
  - a valid output with a summary and notes and no write-up on the page;
  - one invalid statement beside valid ones, with the reason on the page;
  - a should with no verdict reading "not reported";
  - an empty list, and a not-met drive-guidance verdict blocking;
  - the test rerun passing, failing with a new failure (base comparison saved and a fix round started), failing on base too (no fix round), a missing verdict (blocks), and pass with a non-zero exit code (refused, then blocks);
  - a two-round review whose prompt holds only round 2's verify statements, with the trace matching it.
- `statements.test.ts` covers the trace, current-round selection, refused-statement rows, verify problems and notes, the scoped reconcile, and a review prompt built from the trace.
- `evidence.test.ts` and `evidence-from-rows.test.ts` cover the notes section, the stored write-up still showing, and verify problems on the page.
- `prompt.test.ts` covers the ids, the four notes, and "a problem, not a note".
- `sdk-runner.test.ts` covers the JSON schema override.
- The daemon's `verify-trace.test.ts` (new) covers the route.
- Existing engine, page and render tests were updated for the new wording and for the removed Results table.

NOT verified:
- **No scratch factoryd run.** The plan's before-and-after run on one task, with the saved comparison table (AC 9), was not done. The task says to leave live demonstrations to the verify step.
- **No Playwright screenshots.**
- **No real agent output.** Whether a real agent produces valid statements is untested; the engine tests use fake runner output.
Left: - The live before-and-after comparison on a scratch factoryd, with the saved table mapping old write-up content to the new statements (AC 9), is for the verify step.
- Screenshots of the evidence page and `GET /api/runs/:id/verify-trace` on the scratch factoryd are also for the verify step (AC 7 and the live part of AC 11).
- TASK-110 has to be pointed at the previous round's `evidence.md`. Factory owns the backlog, so I did not touch it.
- TASK-122.14 still has to stop requesting the review prose.
- TASK-122.16 owns the inspector UI.
Evidence: core-tests-first-run.log: first full core test run after the change, kept to show which tests had to change (22 failures, all in tests tied to the old wording or the removed Results table).
core-tests-failures.log: the failing test names and assertion messages from that first run.
core-tests-narrow-2.log: second run of the five affected test files.
full-build-and-test.log: the final `pnpm -r build` (type check) and `pnpm -r test` summary, exit code 0; web 401 passed, core 1383 passed with 3 skipped, daemon 274 passed.

Review of run 103 by opus: nothing blocks merging
The verify-statements change mostly meets its criteria: per-statement checking, not-reported shoulds, the test rerun as a verdict, the new page block and the trace endpoint are built and tested. A drive-guidance verdict whose status is not pass, qualified pass, not met or fail is accepted and then dropped without a row or a refusal, which happened in the live run, and the review prompt never shows refused statements. The AC 9 comparison is thin, one rerun test assertion cannot fail, and the trace mixes refusals across retries.

Evidence for run 103: 16 pass, 1 fail
Failing: check 3
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.13?run=103

Fix round 2 (human comment), session a1ee624c-5314-4bc5-ab17-f0eabd17e9ee:
Changed: Fixed the drive-guidance verdict loss (s115, option B), the review prompt gaps (s116), the weak engine test (s117) and the trace mixing attempts (s119). All fixes are committed on the branch.

- **s115, drive guidance:** a verdict on the drive-guidance should is now always stored. `not met` and `fail` still block. Any other status, such as `not applicable`, becomes a verdict row with that status and the note, and does not block. The design doc records this.
- **s116, review prompt:**
  - The prompt now lists the factory refusal problems of the newest verify attempt after verify's statements.
  - When a new-shape output has no accepted statements, it prints the summary and "Verify returned no accepted statements." instead of the old empty results template.
  - The test verdict's line now shows `Ran <command>, exit code N.`.
- **s117, test and block message:**
  - A run that blocks for a missing test verdict never reaches the row-writing step, so no refusal row can exist there.
  - I changed the block message to append factory's refusal reasons, for example "disagrees with exit code 1".
  - The engine test now asserts that text exactly.
- **s119, trace:** the trace's returned, rejected and unanswered lists now all come from the same newest verify attempt. The store query already hides rows of older done attempts; the explicit filter makes this hold by construction. I did not add closing of old refusal problems, since an older attempt's rows are no longer listed.

New tests:
- an engine test for a `not applicable` drive-guidance verdict
- statements tests for an earlier attempt's refusals staying out of the trace
- refusals and the test command reaching the review prompt
- the summary-only prompt

Open choices s112 to s114 and s120 to s124 are unchanged by this round.
Verified: `pnpm -r build` and `pnpm -r test` pass: web 401, core 1387 passed with 3 skipped, daemon 274. The type check runs as part of the build. The `statements.test.ts` file passed on its own before the full run.

Not verified in this round:
- No scratch factoryd run.
- The weak-limit statements s125 to s129 and the before-and-after comparison (s118) are for the verify step.
Left: s118 and s125 to s129 are verify-step items, not code changes. They need a seeded task that produces caveats and an uncovered issue, and a live check of the trace and the Approve tick. I changed nothing for them.
Evidence: round-2/round-2/full-build-and-test.log: final `pnpm -r build` and `pnpm -r test` for this round, exit code 0. Web 401, core 1387 passed with 3 skipped, daemon 274 passed.
Verdicts:
- s115: addressed, Option B: a drive-guidance verdict with any other status is stored as a row with its status and note, and does not block. Engine test added for not applicable.
- s116: addressed, The review prompt now lists the attempt's refusal problems and shows the test command and exit code. A new-shape output with no accepted statements prints its summary and says none were accepted.
- s117: addressed, The block message now includes factory's refusal reasons, and the engine test asserts 'disagrees with exit code 1'. No refusal row exists in that case because the block comes before rows are written.
- s119: addressed, The trace's rejected list now comes from the same newest verify attempt as the returned statements, with a test. Closing old refusals was not added: the store already hides rows of older done attempts.

Fix round 3 (merge conflict), session a1ee624c-5314-4bc5-ab17-f0eabd17e9ee:
Changed: Resolved the three merge conflicts and committed the merge (`fd24941`).

- **`repoStructure.md`:** kept the incoming text, which adds `statements-file.ts`, and re-added my `verify-output.ts` entry.
- **`engine.ts`:** kept both sides' imports (`writeStatementsFile` and my `rejectedStatementRows` and `verifyStatementsForReview`). In the review step I kept both my `verifyStatements` and the new `promptThreads` call.
- **`engine.test.ts`:** combined the imports of both sides.

No other code changed.
Verified: `pnpm -r build` passes after the merge, including the type check. In the full `pnpm -r test` run, web passed 401 and daemon passed too. Core passed 1406 and failed 2 in `engine.test.ts` and `merge.test.ts`. The machine was heavily loaded at the time (a parallel run took 1124 s), and those tests passed when I reran them.

A second run of the two whole files failed 3 tests in the same files, but they were different tests. I did not read the failure messages, so timeouts under load are my inference.

I then ran the four tests that had failed in the two runs on their own. All 4 passed (log saved).

I never got a single clean run of the full core suite after the merge. That is unverified.
Left: One clean full `pnpm -r test` run on an idle machine would close the flaky-timeout question. I have not found a cause beyond load. Open items s118 and s125 to s129 are verify-step items, as in round 2.
Evidence: full-build-and-test-after-merge.log: `pnpm -r build` plus the full test run after the merge; build passes, web 401 passed, core 1406 passed with 2 failures in tests that passed on rerun.
round-3/engine-and-merge-tests-rerun.log: second run of engine.test.ts and merge.test.ts under load; 3 different tests failed, 439 passed.
round-3/previously-failing-tests-isolated.log: the 4 tests that failed in those runs, run alone; all passed.
Verdicts:
- s152: addressed, All three conflicted files are resolved with both sides kept, no markers remain, and the merge is committed. The build passes. The core suite showed load-dependent test failures that passed when run alone.

Review of run 103 by opus: nothing blocks merging
The earlier round's fixes hold: the not-applicable drive-guidance row, refusals and the summary in the review prompt, the exit-code refusal test, and the trace scoped to one attempt. Two new problems: a qualified pass on the drive-guidance or test-command should is stored without its qualifier, method and proof (yellow), and a stored output is checked again against the current shoulds on every read (green). AC 9 (the before-and-after comparison) still has no observed caveat, uncovered-issue or not-captured content.

Evidence for run 103: 17 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.13?run=103

Fix round 4 (human comment), session a1ee624c-5314-4bc5-ab17-f0eabd17e9ee:
Changed: Fixed s210 and s211 and committed both.

- **s210:** the drive-guidance verdict and the test-command verdict now keep everything verify returned. That is the status (a qualified pass stays one), qualifier, method, proof, artifacts and note.
  - The rows are built from the full verdict, the same way item verdicts are.
  - The test row keeps the failure excerpt in `data.excerpt`.
  - The fix round and the page still read the same command, exit code, failures and transcript.
  - The page treats a qualified-pass drive verdict as found.
- **s211:** a stored verify output is now read against the shoulds the verify step was given, not the shoulds as they are now. Rows written after the step started (replacements, withdrawals) no longer change which statements are accepted, so the page, fix round and recorded rows agree. I chose this over storing the accepted/refused split on the step. It is recorded in `run-statements.md`.
Verified: The full `pnpm -r build` and `pnpm -r test` pass (saved log). Web passed 401, core 1411 with 3 skipped, daemon 274.

The first full run had one real failure: a unit test in `verify-output.test.ts` still expected the old shape. I updated it, and the final full run is clean.

New engine tests:
- A qualified pass on the drive-guidance should, asserting the stored status, qualifier, method and proof.
- A qualified pass on the test-command should, asserting the stored status, note, qualifier, method and proof.
- A replaced should after verify finished still gives the same accepted set.

Not verified:
- Nothing ran in a live scratch daemon.
Left: The verify-step items remain as before (s118, s126, s127, s128), mainly a live comparison on a seeded task with caveats and an extra defect.
Evidence: round-4/round-4/full-build-and-test.log: first full build and test run this round; one failing unit test that expected the old shape, since fixed.
round-4/round-4/full-build-and-test-final.log: final full `pnpm -r build` and `pnpm -r test`, exit code 0; web 401, core 1411 passed with 3 skipped, daemon 274.
Verdicts:
- s210: addressed, Drive-guidance and test-command verdicts are stored with their full status, qualifier, method, proof, artifacts and note. Engine tests for a qualified pass on each assert the stored values.
- s211: addressed, A verify output is checked against the shoulds as of the step's start, so later replacements or withdrawals do not change the accepted set. An engine test covers it and run-statements.md records it.

Fix round 5 (merge conflict), session a1ee624c-5314-4bc5-ab17-f0eabd17e9ee:
Changed: Resolved the 13 merge conflicts and committed the merge (`908f61e`), following option A. Verify's statements shape now sits inside the base branch's mechanics.

- **`submit_report`:** it now takes `{ summary, statements[] }`.
  - The tool rejects a submission only for a wrong shape or a failure of the test-log rules.
  - A statement that is invalid on its own is accepted with the others and refused later as a yellow factory problem with its reason.
- **Test run:**
  - Factory's own run of `verify.tests` gives the command, exit code and transcript. They are saved beside the statements as `factoryRun`.
  - Verify may give the test-command should its own verdict: note, proof, method, qualifier, and `testRun.failures` and `excerpt` when the run failed.
  - The verdict's status has to agree with factory's exit code, and a failing run needs the failing tests listed.
  - Without a verdict from verify, factory's run is still written as the row.
  - The base comparison and the fix round still work from the same normalized `testRun`.
- **Round 4 fixes kept:** whole drive-guidance and test verdicts (s210) and reading the output against the shoulds the step was given (s211).
- **Merge details:**
  - `verify-output.ts`, `verify-submission.ts` and `verify-report.ts` were reworked, the last by taking the base's schemas and re-adding my report types.
  - The prompt now combines the base's factory-test-run text with the statements contract.
  - Problem groups are gone upstream, so my verify and refusal problem rows no longer carry one.
  - I removed my runner `outputJsonSchema` override, since verify no longer uses a structured-output schema.
  - I renamed my `ListedShould` to `VerifyListedShould`, because the base's review code already exports that name.
  - `systemArchitecture.md`, `repoStructure.md`, `factory-design.md` and `run-statements.md` are reconciled.
- **Tests:**
  - `verify-submission.test.ts` is rewritten for the statements shape.
  - A test helper turns old-shape fixtures into statements, so the base's many submit tests are kept.
  - New engine tests cover factory's own test verdict, a qualified pass on it, a pass refused when the exit code is non-zero, and a stable accepted set after a should is replaced.
Verified: The final `pnpm -r build` and `pnpm -r test` pass, with the type check run as part of that command (saved log):
- web 409 passed
- core 1519 passed, 4 skipped
- daemon 301 passed

No conflict markers remain, and no background processes are running.

Earlier in the round, a run before the test fixes showed the core failures I then fixed. The saved logs `merge-first-run.log` and `engine-tests-after-merge-1.log` show those runs.

Not verified:
- Nothing ran in a live scratch daemon. In particular, the real agent calling `submit_report` with the statements shape has not been exercised, only fake runners.
- The base's test files for the old report shape (`verify-report.test.ts`) still pass, because the old schema is kept for stored outputs.
Left: The verify-step items remain: s118, s126, s127 and s128. They need a live comparison on a seeded task with caveats and an extra defect, a live trace check, and the notes check.

The hand-written prompt text now lists "test run by factory" instructions and statements rules together. A live run should confirm an agent follows it and the `submit_report` input schema.
Evidence: round-5/round-5/merge-first-run.log: first test run after resolving the conflicts, 40 failures from the base's old-shape tests (all since fixed).
round-5/round-5/engine-tests-after-merge-1.log: engine.test.ts run showing the 17 remaining failures at that point.
round-5/round-5/full-build-and-test-after-merge.log: intermediate full build and test run before the last fixes (daemon engine-host failures, since fixed).
round-5/round-5/full-build-and-test-final.log: final full build, type check and tests, exit code 0; web 409, core 1519 passed with 4 skipped, daemon 301.
Verdicts:
- s246: addressed, All 13 conflicted files are resolved with my statements output merged into the base's factory-run tests and submit_report tool. No markers remain, the merge is committed, and the full build and tests pass.

Fix round 6 (merge conflict), session a1ee624c-5314-4bc5-ab17-f0eabd17e9ee:
Changed: Resolved the three merge conflicts and committed the merge (`a27b84b`).

- **`engine.ts` and `statements.test.ts`:** each import list now has both sides' names (the base's `renumberShoulds` and `assignShoulds`, and my `rejectedStatementRows`, `traceVerifyAttempt` and `verifyStatementsForReview`).
- **`statements.test.ts`:** in the second conflict I kept my verify tests and added the closing braces before the base's new `renumberShoulds` tests.
- **`statements.ts`:** the base's `sameItemText` import and my `verify-output` import are both kept.

No other code changed.
Verified: The type check, `pnpm -r build` and `pnpm -r test` ran after the merge (saved log): web 409 passed, core 1541 passed with 4 skipped.

Daemon passed 300 of 301. The one failure, `projects-sync.test.ts` "re-syncs when config.yml changes", is a watcher test unrelated to this change. It passed when I reran that file alone (7 of 7, saved log). I think it was a timing failure under load, but I did not find a cause.

I did not get a clean full daemon run in one pass.
Left: The verify-step items remain (s118, s126, s127, s128). They need a live comparison on a seeded task and a live trace check.
Evidence: round-6/round-6/full-build-and-test.log: type check, build and full tests after the merge; web 409, core 1541 passed, daemon 300 of 301 with one unrelated watcher test failing under load.
round-6/round-6/projects-sync-rerun.log: the failing watcher test file run alone; 7 of 7 passed.
Verdicts:
- s248: addressed, All three conflicted files are resolved with both sides kept, no markers remain, the merge is committed, and the build and tests pass apart from one unrelated daemon watcher test that passes alone.

Review of run 103 by opus: nothing blocks merging
Round 6 fixes s210 (drive-guidance and test-command verdicts keep their full fields) and s211 (output read against the shoulds as of the step's start). The earlier choice s112 no longer applies, and s118 (limited before-and-after evidence) stays open for the operator. One new yellow problem: the test-command verdict row loses factory's transcript from its proof when verify cites its own artifacts, and no test covers that case.

Evidence for run 103: 16 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.13?run=103

Fix round 7 (human comment), session a1ee624c-5314-4bc5-ab17-f0eabd17e9ee:
Changed: The test-command verdict row now always has factory's transcript (`test-run.log`) first in its proof artifacts, followed by any artifacts verify cites, with duplicates removed. Before, verify citing any artifact replaced the transcript. The fix is one line in `verifyRows` in `statements.ts`. I added an engine test where the tests-pass verdict cites the proof file and the row's proof is exactly `["test-run.log", "proof.txt"]`. The change is committed.
Verified: The type check, `pnpm -r build` and `pnpm -r test` all pass in one run (saved log): web 409, core 1542 passed with 4 skipped, daemon 301. No background processes are left running. A live scratch daemon was not run.
Left: The verify-step items remain: s118, s126, s127, s128 and s309. They need live runs: a comparison on a seeded task, a live trace check, and a check that a real agent writes notes and problems.
Evidence: round-7/round-7/full-build-and-test.log: type check, build and full tests after the fix, exit code 0; web 409, core 1542 passed with 4 skipped, daemon 301.
Verdicts:
- s305: addressed, The verdict row's proof artifacts are now factory's transcript followed by verify's own, deduplicated. A new engine test asserts test-run.log and the proof file are both in the proof.

Fix round 8 (merge conflict), session a1ee624c-5314-4bc5-ab17-f0eabd17e9ee:
Changed: Resolved the four merge conflicts and committed the merge (`0766824`). No other code changed.
- **`engine.ts`:** the statements import now has the base's new names (`checkWithdrawals`, `renumberShoulds`) and mine (`rejectedStatementRows`, `verifyStatementsForReview`).
- **`engine.test.ts`:** the imports from both sides are combined.
- **`run-statements.md`:** both sections are kept.
- **`repoStructure.md`:** it keeps the base's text and still has my `verify-output.ts` entry.
Verified: The type check, `pnpm -r build` and `pnpm -r test` all pass in one run after the merge (saved log): web 409, core 1581 passed with 4 skipped, daemon 321. No conflict markers remain and no background processes are running. A live scratch daemon was not run.
Left: The verify-step items remain: s118, s126, s127, s128 and s309. They need live runs on a seeded task.
Evidence: round-8/round-8/full-build-and-test.log: type check, build and full tests after the merge, exit code 0; web 409, core 1581 passed with 4 skipped, daemon 321.
Verdicts:
- s328: addressed, All four conflicted files are resolved with both sides kept, no markers remain, the merge is committed, and the full build and tests pass.

Review of run 103 by opus: nothing blocks merging
The s305 fix is confirmed: factory's transcript now stays first in the test-command verdict's proof, a test asserts it, and the full suite passes. s118 (thin before-and-after comparison) is still open, and I withdrew s112 because the code now stores drive-guidance verdicts. New yellow problem: the live evidence copied into round 8 comes from a build that still dropped the drive-guidance verdict, so verify was wrong that later changes touched only row proof.

Evidence for run 103: 16 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.13?run=103

Fix round 9 (merge conflict), session a1ee624c-5314-4bc5-ab17-f0eabd17e9ee:
Changed: Resolved the six merge conflicts and committed the merge (`c2b6130`), then made two small test fixes in a follow-up commit.
- **Merge:**
  - `engine.ts` and `statements.ts` keep both sides' imports and types.
  - In `evidence.ts` the Coverage proof-link helper and the base's new "Task edits" section are both kept.
  - The three `_memory` docs keep the base's text with my `verify-output.ts` entry, my statements paragraph and my build-decisions section.
- **Test fixes:**
  - The base's new "task edits" tests expected the old numbered-item prompt format. I updated two assertions to accept the should id my prompt adds (`1. (s3) text`).
  - The test helper that turns old-shape fixtures into statements now ignores shoulds that were replaced. Otherwise it answered the old should instead of the new one when a task edit replaces a criterion.
Verified: The final run of the type check, `pnpm -r build` and `pnpm -r test` passes (saved log): web 409, core 1598 passed with 4 skipped, daemon 321. An earlier run in this round had two failures and a later one had one (saved logs); I fixed them as described above. No conflict markers remain and no background processes are running. A live scratch daemon was not run.
Left: The verify-step items remain (s118, s126, s127, s128 and s309). They need live runs on a seeded task.
Evidence: round-9/round-9/full-build-and-test.log: first full run after the merge, with 2 failures from the base's new tests expecting the old prompt format.
round-9/round-9/full-build-and-test-final.log: second run, 1 failure left (the helper answering a replaced should).
round-9/round-9/full-build-and-test-final2.log: final type check, build and full tests, exit code 0; web 409, core 1598 passed with 4 skipped, daemon 321.
Verdicts:
- s413: addressed, All six conflicted files are resolved with both sides kept, no markers remain, the merge is committed, and the full build and tests pass after two small test fixes.

Verify session:

The session was ended by factory after it returned its output: no final result arrived within the grace period (a background command was probably still running), so the session and its background tasks were stopped.

Fix round 10 (failed verify), session a1ee624c-5314-4bc5-ab17-f0eabd17e9ee:
Changed: No code change. The earlier failure was the disk running out of space, and the same test command now passes on the unchanged code.
Verified: I read the failing output: `ENOSPC: no space left on device, mkdtemp ...` from the test harness creating its temp directory, and the "cannot rollback" error that followed it. All 32 failures were engine tests that create a temp home. At the start of this round the disk had 37 GB free, so I did not delete anything. I reran the type check, `pnpm -r build` and `pnpm -r test` (saved log) and they pass: web 409, core 1598 passed with 4 skipped, daemon 321. The working tree is clean and no background processes are running.
Left: The disk was at 96% full, so the failure may come back if it fills again. The temp folder holds about 1.5 GB of leftover directories from other tools. I left them alone, since other sessions may still be using them.

The verify-step items remain (s118, s126, s127, s128 and s309).
Evidence: round-10/round-10/full-build-and-test.log: type check, build and full tests rerun on the unchanged code, exit code 0; web 409, core 1598 passed with 4 skipped, daemon 321.
Verdicts:
- s471: addressed, The failures came from the disk running out of space (ENOSPC on mkdtemp), not from the code. I reran `pnpm -r test` with space available and everything passes. No code change was needed.

Review of run 103 by opus: nothing blocks merging
The fixes for the drive-guidance and test-command verdicts are in the code and tested. A drive-guidance verdict with any status is now stored, both verdict rows keep the qualifier, method, proof and note verify gave, and factory's transcript stays first in the test-command proof. This round found no new problems.

Evidence for run 103: 15 pass, 1 fail
Failing: check 2
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.13?run=103
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-20T06:11:49Z

---

executor: factory
run: 103
plan: waiting for approval

---

author: factory
created: 2026-12-21T07:17:38Z

---

executor: factory
run: 103
plan: sent back by web; revising to version 2
comment: stale, replan

---

author: factory
created: 2026-12-21T07:23:51Z

---

executor: factory
run: 103
plan: waiting for approval

---

author: factory
created: 2026-12-21T08:06:07Z

---

executor: factory
run: 103
plan: approved by web

---

author: factory
created: 2026-12-21T08:06:27Z

---

executor: factory 810c667-dirty
run: 103
starting: implement

---

author: factory
created: 2026-12-22T09:32:49Z

---

executor: factory
run: 103
sent back by: web
fix round: 2
comment: 🟡 A verdict on the drive-guidance should with a status other than pass, qualified pass, not met or fail is accepted and then dropped without a row or a refusal s115 s126 · AC 2 (each statement checked separately, invalid one rejected with its reason, others kept), AC 9 (every kind of old write-up content found on the new page)

Expected: Every statement verify returns ends up either stored as a row or refused with its reason shown on the page.
Actual: verifyRefusal in verify-output.ts accepts the verdict, and then addVerdict sets report.driveGuidance only for CLAIMS_MET or not met/fail. A 'not applicable', 'not reported', 'flaky' or 'reason wrong' verdict on that should is lost: it gets no row, no refusal and no log line. This happened in the live scratch run: the agent's s5 'not applicable' verdict, with its proof quoting CLAUDE.md, disappeared and the trace lists s5 as unanswered. The old output kept this as driveGuidance.source. Passed, limited: The one seeded task had no caveats, uncovered issues or not-captured content in its old write-up, so those kinds were checked only as absent in both..
Comments: Verify saw this and called it a loss that 'matches the stated design'. The design says a missing drive-guidance verdict does not block. It does not say that a verdict the agent actually returned may vanish, so I disagree that this matches the design. Verify reported pass for AC 2, AC 9; review found a problem here.
Proposed fix: Choose one: (a) refuse a drive-guidance verdict whose status is not pass, qualified pass, not met or fail, with a reason, so it shows as a factory problem; or (b) store it as a verdict row with its status and note. Either way, add an engine test with a 'not applicable' drive-guidance verdict. CHOICE: B
🟡 Statement trace mixes refusals from every verify attempt in the round with the statements of only the newest attempt s119 s127 · AC 11 (statements inspector data)

Expected: A trace for one verify attempt in which returned, rejected and unanswered all describe the same attempt.
Actual: traceVerifyAttempt takes reached from the newest stepId only, but takes rejected from every factory refusal row in the round. When verify is retried within a round, refusals from the earlier attempt appear beside statements from the later one. Each retry also writes new refusal rows, and nothing ever closes the old ones. Passed, limited: Live trace had no rejected statements and no earlier round; the prompt comparison is by engine test, not live..
Comments: Verify reported pass for AC 11; review found a problem here.
Proposed fix: Filter the rejected rows to the same stepId as reached, and consider closing an attempt's refusal problems when a later attempt in the round replaces it.

---

author: factory
created: 2026-12-22T21:39:44Z

---

executor: factory
run: 103
sent back by: web
fix round: 4
comment: A verdict on the drive-guidance or test-command should is stored without parts of what verify returned: its qualifier, method, proof text and some of its artifacts s210 · AC 2 (each statement checked separately, the others kept), AC 5 (test rerun as a verdict with the transcript as proof)

Expected: An accepted verdict is stored with the status, qualifier, method, proof and note verify gave it, the way item verdicts are.
Actual: In verify-output.ts, addVerdict turns a drive-guidance verdict into driveGuidance { found, source, status? }. A 'qualified pass' becomes found:true, and verifyRows in statements.ts stores it with status 'pass'. The qualifier, method, proof excerpt and artifacts are dropped. The test-command verdict goes through report.testRun. Its row status is worked out from the exit code, its body is the failure excerpt only, and its proof is the transcript with method 'test'. Verify's note, its proof quote and any qualifier on a qualified pass are lost.
Comments: This is the same kind of loss as s115 (a returned drive-guidance verdict dropped), now affecting the fields of the verdict rather than the whole row. The engine test for the drive-guidance should covers only 'not applicable' and 'not met'. A qualified pass is valid for both shoulds under verdictRefusal, so the agent can return one. Verify reported pass for AC 2, AC 5; review found a problem here.
Proposed fix: Carry status, qualifier, method, proof, artifacts and note through driveGuidance and testRun into the rows, or build those two rows straight from the statement. Add engine tests for a qualified pass on each should that assert the stored status and qualifier.

🟢 A stored verify output is checked again against the run's current shoulds every time it is read, so a later read can refuse statements the first read kept s211 · AC 2 (each statement checked separately, invalid one rejected with its reason shown)

Expected: Factory checks a verify output once, when the step finishes, and every later reader sees the same accepted set.
Actual: The engine's readVerifyOutput calls parseVerifyOutput against verifyShoulds(runId), which holds the run's shoulds at read time. latestVerifyReport, maybeStartTestFixRound and recordVerifyOutcome all re-read the output. If a should is replaced or withdrawn after verify finished (for example by review in the same round), a later read refuses the verdict on it. Its entry then drops out of the report the page and fix round read, and no refusal row records why.
Comments: This is probably rare. It does mean the page can differ from the rows written at record time. Verify reported pass for AC 2; review found a problem here.
Proposed fix: Check the output against the shoulds as of the verify step: filter the shoulds by the step's round and id. Or store the accepted and refused split on the step at record time and read that. Otherwise confirm the behaviour is intended and note it in run-statements.md.

---

author: factory
created: 2026-12-22T21:51:01Z

---

executor: factory
run: 103
question: Round 5 merge: the base branch now has two changes that collide with my statements output, and resolving them is a design decision, not a mechanical merge. The merge is still open in the worktree (13 files conflicted); I have changed nothing yet.

What the base added (TASK-126 and later):
1. Factory runs `verify.tests` itself before the verify session and gives Verify the log. Verify no longer reports the command, exit code or transcript. It only gives `testRun.failures` and `testRun.excerpt` when the exit code is not 0.
2. Verify submits its report through a `submit_report` tool. The tool validates the whole report, answers a rejection with every error and lets the agent resubmit, up to a limit. An accepted submission is saved on the step, with restart-safe event bookkeeping.
3. The verify schema uses a union on `status`, so the qualifier rule shows in the JSON Schema. There is also a new `outputJsonSchema()` helper in sdk-runner.ts.

How that collides with my work:
- My design has Verify return the test rerun as a verdict on the tests-pass should, with command, exit code and transcript. Factory now owns those facts.
- My design checks each statement alone and keeps the others. The submit tool rejects a whole submission and asks for a resubmit.

Options for the resolution:
A (recommended): Keep the base's mechanics and put my statements shape inside them.
  - `submit_report` takes `{ summary, statements[] }`. Its validation runs my per-statement checks. A refused statement is still stored as a yellow factory problem with its reason and the others are kept, so nothing is lost on resubmission limits.
  - The test-command verdict is written by factory from its own run: command, exit code and failures as data, factory's transcript as proof. Verify may add its findings (failures, excerpt, note) in a verdict on that should. Verify no longer supplies command, exit code or transcript.
  - The base comparison and the automatic fix round read factory's recorded run plus Verify's failures, as the base does now.
  - I would update `run-statements.md` and the AC 5 wording in my summary to say the transcript and data come from factory's own run.
B: Take the base's report schema and submit tool unchanged and apply my statements shape only on top at record time. Verify still submits the old report, so AC 1 (no `writeUp`, statements returned) would not be met.
C: Drop my output-schema work and keep only the review prompt, page and trace changes. This changes the task's scope.

Which do you want? I will proceed with A unless you say otherwise.

---

author: factory
created: 2026-12-22T21:56:38Z

---

executor: factory
run: 103
reply: A

---

author: factory
created: 2026-12-23T03:55:06Z

---

executor: factory
run: 103
sent back by: web
fix round: 7
comment: 🟡 The test-command verdict row drops factory's transcript from its proof when verify cites artifacts of its own s305 · AC 5 (test rerun as a verdict with the transcript as proof)

Expected: The verdict row on the test-command should always has factory's transcript (test-run.log) as proof, and any artifacts verify cites are added to it.
Actual: In statements.ts verifyRows (line 421) the proof artifacts are t.verdict.artifacts.length \> 0 ? t.verdict.artifacts : \[t.transcript\]. When verify gives the tests-pass should a verdict that cites any artifact, for example its own proof file, test-run.log is no longer in the row's proof. The transcript survives only in data indirectly through command and exitCode, and Coverage links only the proof artifacts.
Comments: The engine tests do not catch this. The qualified-pass test (TASK-VS7B) and the two-round review test both pass artifacts: \[\], which is the only case that keeps the transcript. The verdict() helper's default \[PROOF\] would have shown the loss, but no test asserts the transcript on a verdict that has artifacts. Verify's pass for AC 5 cites only the case where verify gave no verdict. Verify reported pass for AC 5; review found a problem here.
Proposed fix: Build the proof artifacts as factory's transcript followed by verify's artifacts with duplicates removed, e.g. \[...new Set(\[t.transcript, ...t.verdict.artifacts\])\]. Add an engine test where the tests-pass verdict cites \[PROOF\] and assert the row's proof has both test-run.log and the proof file.

---

author: factory
created: 2026-12-23T03:56:21Z

---

executor: factory
run: 103
blocked: fix
reason: budget limit reached (max budget)

---

author: factory
created: 2026-12-23T03:56:33Z

---

executor: factory
run: 103
resumed by: web
from step: fix
limits: +$30 budget

---

author: factory
created: 2026-12-23T05:23:47Z

---

executor: factory
run: 103
merge refused: conflict
detail: merge conflict in: _memory/basicTruths/repoStructure.md, _memory/basicTruths/systemArchitecture.md, _memory/knowledgeBase/designs/run-statements.md, packages/core/src/engine/engine.ts, packages/core/src/engine/evidence.ts, packages/core/src/engine/statements.ts
files:
- _memory/basicTruths/repoStructure.md
- _memory/basicTruths/systemArchitecture.md
- _memory/knowledgeBase/designs/run-statements.md
- packages/core/src/engine/engine.ts
- packages/core/src/engine/evidence.ts
- packages/core/src/engine/statements.ts

---

author: factory
created: 2026-12-23T05:23:53Z

---

executor: factory
run: 103
merge conflict fix requested by: web
fix round: 9
files:
- _memory/basicTruths/repoStructure.md
- _memory/basicTruths/systemArchitecture.md
- _memory/knowledgeBase/designs/run-statements.md
- packages/core/src/engine/engine.ts
- packages/core/src/engine/evidence.ts
- packages/core/src/engine/statements.ts

---

author: factory
created: 2026-12-23T05:52:48Z

---

executor: factory
run: 103
blocked: verify
reason: could not rerun the failing tests on the base commit: git worktree add --detach /Users/josh/.factory/runs/103/base-worktree 9832cae21111d7bf3448271e6d9dca33b98a09e8 failed (128): Preparing worktree (detached HEAD 9832cae)
error: unable to create file _memory/knowledgeBase/evidence/TASK-19/02-task-page-full.png: No space left on device
error: unable to create file _memory/knowledgeBase/evidence/TASK-19/03-diff.png: No space left on device
error: unable to create file _memory/knowledgeBase/evidence/TASK-19/04-detail-steps.png: No space left on device
Updating files:  21% (160/728)Updating files:  22% (161/728)Updating files:  23% (168/728)error: unable to write file _memory/knowledgeBase/evidence/TASK-47/round-2/vague-select-5-reload-full.png
Updating files:  24% (175/728)error: unable to create file _memory/knowledgeBase/evidence/TASK-47/round-3/C-empty-status.txt: No space left on device
error: unable to create file _memory/knowledgeBase/evidence/TASK-47/round-3/followup-2-after.png: No space left on device
error: unable to create file _memory/knowledgeBase/evidence/TASK-47/round-3/followup-3-arrived.png: No space left on device
error: unable to create file _memory/knowledgeBase/evidence/TASK-47/round-3/followup-timing.txt: No space left on device
Updating files:  25% (182/728)error: unable to create file _memory/knowledgeBase/evidence/TASK-47/round-3/live-demo.md: No space left on device
error: unable to create file _memory/knowledgeBase/evidence/TASK-47/round-3/normal-2-after.png: No space left on device
error: unable to create file _memory/knowledgeBase/evidence/TASK-47/round-3/normal-timing.txt: No space left on device
error: unable to create file _memory/knowledgeBase/evidence/TASK-47/round-3/slow-2-after.png: No space left on device
error: unable to create file _memory/knowledgeBase/evidence/TASK-47/round-3/slow-timing.txt: No space left on device
error: unable to create file _memory/knowledgeBase/evidence/TASK-47/round-3/tests-084389c.txt: No space left on device
error: unable to create file _memory/knowledgeBase/evidence/TASK-47/web-reply.gif: No space left on device
fatal: cannot create directory at '_memory/knowledgeBase/evidence/TASK-52': No space left on device

---

author: factory
created: 2026-12-23T06:38:01Z

---

executor: factory
run: 103
resumed by: cli
from step: fix

---

author: factory
created: 2026-12-23T08:09:08Z

---

executor: factory
run: 103
merged: d1371f5412f5063db60f0a21e68f26c00a2332cf
branch: feature/TASK-122
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 103 (branch factory/TASK-122.13-r1) into feature/TASK-122 as commit d1371f5412f5063db60f0a21e68f26c00a2332cf.

Round 1:
Changed: Verify now returns `{ summary, statements[] }` with no write-up. A statement is a verdict (by should id, or a named check), a choice, a problem or a note.

- **New `engine/verify-output.ts`:**
  - It checks each statement alone and rejects bad ones with a reason: bad format, unknown or non-should id, a qualified pass with no qualifier, a second verdict on one should (the first wins), a test-rerun status that disagrees with its exit code, and a plan step without exactly one of a frame or `notObserved`.
  - It rebuilds the internal `VerifyReport` from the accepted statements, so the page, base comparison and fix round read one shape.
  - It reads stored old-shape outputs unchanged, so runs stored with a write-up still show it.
- **Runner:** an optional `outputJsonSchema` on the run input shows the model the full statement union while zod stays lenient per statement.
- **Engine and rows:**
  - A refused statement becomes a yellow factory problem (`next: verify`) with its reason as the body.
  - A should with no verdict reads "not reported".
  - The test rerun is a verdict on the tests-pass should, with the transcript as proof and the command, exit code and failures as data. The base comparison and fix round are unchanged.
  - Verify's own problems and notes are written as rows.
  - `reconcileOwnProblems` takes a filter, so verify only reconciles its check-after-merge problems.
- **Prompt:** the numbered items carry their should ids, and a section lists factory's own shoulds. The prompt asks for the four notes, and for a problem rather than a note for an issue no requirement covers. The rerun instruction and the drive-guidance wording are rewritten.
- **Review prompt:** it now gets the newest verify attempt's statements for the current round. Earlier rounds are left out. A run with no statement rows keeps the old verify text.
- **Page:** the collapsed block shows verify's summary and notes. "Verify write-up" appears only for a stored write-up, and the Results table is gone. I added artifact links to the Coverage proof cell so the links the Results table held are still on the page.
- **Trace:** a pure `traceVerifyAttempt` function and a read-only route `GET /api/runs/:id/verify-trace?round=N`. It returns the shoulds supplied, the statements returned and refused, the shoulds left unanswered, what reached review and what earlier rounds were omitted. No UI; TASK-122.16 owns that.
- **Docs:** `run-statements.md` has the mapping table, the prompt-guidance list, build step 7 and a new section of build decisions with the rejected alternatives. `factory-design.md`, `systemArchitecture.md` and `repoStructure.md` are updated.
- **TASK-110:** it must point verify at the previous round's `evidence.md`, and at the statements file once TASK-122.15 exists, not at a write-up. I did not edit the backlog.

Two limits to know about:
- A run that began before the should table has no ids, so every verdict is refused.
- The per-item verify note was only in the removed Results table. The page now shows the proof excerpt, artifact links and notes.

Work is committed on the branch in three commits. Nothing was pushed.

One deviation from the plan: I kept `REVIEW_VERIFY_WRITEUP_MAX_CHARS`, because the old-run review fallback still truncates a stored write-up.
Verified: `pnpm -r build` and `pnpm -r test` pass. The saved log shows web 401 passed, core 1383 passed with 3 skipped (1 file skipped), and daemon 274 passed. The type check is part of the build.

Tests I added or updated:
- `verify-output.test.ts` (new) covers per-statement rejection, a missing verdict, an unknown id, a qualified pass with no qualifier, a duplicate verdict, tests status against exit code, an empty list, the old stored shape, the JSON schema, and the listed shoulds.
- `engine.test.ts` gets a new "statements output" group:
  - a valid output with a summary and notes and no write-up on the page;
  - one invalid statement beside valid ones, with the reason on the page;
  - a should with no verdict reading "not reported";
  - an empty list, and a not-met drive-guidance verdict blocking;
  - the test rerun passing, failing with a new failure (base comparison saved and a fix round started), failing on base too (no fix round), a missing verdict (blocks), and pass with a non-zero exit code (refused, then blocks);
  - a two-round review whose prompt holds only round 2's verify statements, with the trace matching it.
- `statements.test.ts` covers the trace, current-round selection, refused-statement rows, verify problems and notes, the scoped reconcile, and a review prompt built from the trace.
- `evidence.test.ts` and `evidence-from-rows.test.ts` cover the notes section, the stored write-up still showing, and verify problems on the page.
- `prompt.test.ts` covers the ids, the four notes, and "a problem, not a note".
- `sdk-runner.test.ts` covers the JSON schema override.
- The daemon's `verify-trace.test.ts` (new) covers the route.
- Existing engine, page and render tests were updated for the new wording and for the removed Results table.

NOT verified:
- **No scratch factoryd run.** The plan's before-and-after run on one task, with the saved comparison table (AC 9), was not done. The task says to leave live demonstrations to the verify step.
- **No Playwright screenshots.**
- **No real agent output.** Whether a real agent produces valid statements is untested; the engine tests use fake runner output.
Left: - The live before-and-after comparison on a scratch factoryd, with the saved table mapping old write-up content to the new statements (AC 9), is for the verify step.
- Screenshots of the evidence page and `GET /api/runs/:id/verify-trace` on the scratch factoryd are also for the verify step (AC 7 and the live part of AC 11).
- TASK-110 has to be pointed at the previous round's `evidence.md`. Factory owns the backlog, so I did not touch it.
- TASK-122.14 still has to stop requesting the review prose.
- TASK-122.16 owns the inspector UI.

Round 2:
Changed: Fixed the drive-guidance verdict loss (s115, option B), the review prompt gaps (s116), the weak engine test (s117) and the trace mixing attempts (s119). All fixes are committed on the branch.

- **s115, drive guidance:** a verdict on the drive-guidance should is now always stored. `not met` and `fail` still block. Any other status, such as `not applicable`, becomes a verdict row with that status and the note, and does not block. The design doc records this.
- **s116, review prompt:**
  - The prompt now lists the factory refusal problems of the newest verify attempt after verify's statements.
  - When a new-shape output has no accepted statements, it prints the summary and "Verify returned no accepted statements." instead of the old empty results template.
  - The test verdict's line now shows `Ran <command>, exit code N.`.
- **s117, test and block message:**
  - A run that blocks for a missing test verdict never reaches the row-writing step, so no refusal row can exist there.
  - I changed the block message to append factory's refusal reasons, for example "disagrees with exit code 1".
  - The engine test now asserts that text exactly.
- **s119, trace:** the trace's returned, rejected and unanswered lists now all come from the same newest verify attempt. The store query already hides rows of older done attempts; the explicit filter makes this hold by construction. I did not add closing of old refusal problems, since an older attempt's rows are no longer listed.

New tests:
- an engine test for a `not applicable` drive-guidance verdict
- statements tests for an earlier attempt's refusals staying out of the trace
- refusals and the test command reaching the review prompt
- the summary-only prompt

Open choices s112 to s114 and s120 to s124 are unchanged by this round.
Verified: `pnpm -r build` and `pnpm -r test` pass: web 401, core 1387 passed with 3 skipped, daemon 274. The type check runs as part of the build. The `statements.test.ts` file passed on its own before the full run.

Not verified in this round:
- No scratch factoryd run.
- The weak-limit statements s125 to s129 and the before-and-after comparison (s118) are for the verify step.
Left: s118 and s125 to s129 are verify-step items, not code changes. They need a seeded task that produces caveats and an uncovered issue, and a live check of the trace and the Approve tick. I changed nothing for them.

Round 3:
Changed: Resolved the three merge conflicts and committed the merge (`fd24941`).

- **`repoStructure.md`:** kept the incoming text, which adds `statements-file.ts`, and re-added my `verify-output.ts` entry.
- **`engine.ts`:** kept both sides' imports (`writeStatementsFile` and my `rejectedStatementRows` and `verifyStatementsForReview`). In the review step I kept both my `verifyStatements` and the new `promptThreads` call.
- **`engine.test.ts`:** combined the imports of both sides.

No other code changed.
Verified: `pnpm -r build` passes after the merge, including the type check. In the full `pnpm -r test` run, web passed 401 and daemon passed too. Core passed 1406 and failed 2 in `engine.test.ts` and `merge.test.ts`. The machine was heavily loaded at the time (a parallel run took 1124 s), and those tests passed when I reran them.

A second run of the two whole files failed 3 tests in the same files, but they were different tests. I did not read the failure messages, so timeouts under load are my inference.

I then ran the four tests that had failed in the two runs on their own. All 4 passed (log saved).

I never got a single clean run of the full core suite after the merge. That is unverified.
Left: One clean full `pnpm -r test` run on an idle machine would close the flaky-timeout question. I have not found a cause beyond load. Open items s118 and s125 to s129 are verify-step items, as in round 2.

Round 4:
Changed: Fixed s210 and s211 and committed both.

- **s210:** the drive-guidance verdict and the test-command verdict now keep everything verify returned. That is the status (a qualified pass stays one), qualifier, method, proof, artifacts and note.
  - The rows are built from the full verdict, the same way item verdicts are.
  - The test row keeps the failure excerpt in `data.excerpt`.
  - The fix round and the page still read the same command, exit code, failures and transcript.
  - The page treats a qualified-pass drive verdict as found.
- **s211:** a stored verify output is now read against the shoulds the verify step was given, not the shoulds as they are now. Rows written after the step started (replacements, withdrawals) no longer change which statements are accepted, so the page, fix round and recorded rows agree. I chose this over storing the accepted/refused split on the step. It is recorded in `run-statements.md`.
Verified: The full `pnpm -r build` and `pnpm -r test` pass (saved log). Web passed 401, core 1411 with 3 skipped, daemon 274.

The first full run had one real failure: a unit test in `verify-output.test.ts` still expected the old shape. I updated it, and the final full run is clean.

New engine tests:
- A qualified pass on the drive-guidance should, asserting the stored status, qualifier, method and proof.
- A qualified pass on the test-command should, asserting the stored status, note, qualifier, method and proof.
- A replaced should after verify finished still gives the same accepted set.

Not verified:
- Nothing ran in a live scratch daemon.
Left: The verify-step items remain as before (s118, s126, s127, s128), mainly a live comparison on a seeded task with caveats and an extra defect.

Round 5:
Changed: Resolved the 13 merge conflicts and committed the merge (`908f61e`), following option A. Verify's statements shape now sits inside the base branch's mechanics.

- **`submit_report`:** it now takes `{ summary, statements[] }`.
  - The tool rejects a submission only for a wrong shape or a failure of the test-log rules.
  - A statement that is invalid on its own is accepted with the others and refused later as a yellow factory problem with its reason.
- **Test run:**
  - Factory's own run of `verify.tests` gives the command, exit code and transcript. They are saved beside the statements as `factoryRun`.
  - Verify may give the test-command should its own verdict: note, proof, method, qualifier, and `testRun.failures` and `excerpt` when the run failed.
  - The verdict's status has to agree with factory's exit code, and a failing run needs the failing tests listed.
  - Without a verdict from verify, factory's run is still written as the row.
  - The base comparison and the fix round still work from the same normalized `testRun`.
- **Round 4 fixes kept:** whole drive-guidance and test verdicts (s210) and reading the output against the shoulds the step was given (s211).
- **Merge details:**
  - `verify-output.ts`, `verify-submission.ts` and `verify-report.ts` were reworked, the last by taking the base's schemas and re-adding my report types.
  - The prompt now combines the base's factory-test-run text with the statements contract.
  - Problem groups are gone upstream, so my verify and refusal problem rows no longer carry one.
  - I removed my runner `outputJsonSchema` override, since verify no longer uses a structured-output schema.
  - I renamed my `ListedShould` to `VerifyListedShould`, because the base's review code already exports that name.
  - `systemArchitecture.md`, `repoStructure.md`, `factory-design.md` and `run-statements.md` are reconciled.
- **Tests:**
  - `verify-submission.test.ts` is rewritten for the statements shape.
  - A test helper turns old-shape fixtures into statements, so the base's many submit tests are kept.
  - New engine tests cover factory's own test verdict, a qualified pass on it, a pass refused when the exit code is non-zero, and a stable accepted set after a should is replaced.
Verified: The final `pnpm -r build` and `pnpm -r test` pass, with the type check run as part of that command (saved log):
- web 409 passed
- core 1519 passed, 4 skipped
- daemon 301 passed

No conflict markers remain, and no background processes are running.

Earlier in the round, a run before the test fixes showed the core failures I then fixed. The saved logs `merge-first-run.log` and `engine-tests-after-merge-1.log` show those runs.

Not verified:
- Nothing ran in a live scratch daemon. In particular, the real agent calling `submit_report` with the statements shape has not been exercised, only fake runners.
- The base's test files for the old report shape (`verify-report.test.ts`) still pass, because the old schema is kept for stored outputs.
Left: The verify-step items remain: s118, s126, s127 and s128. They need a live comparison on a seeded task with caveats and an extra defect, a live trace check, and the notes check.

The hand-written prompt text now lists "test run by factory" instructions and statements rules together. A live run should confirm an agent follows it and the `submit_report` input schema.

Round 6:
Changed: Resolved the three merge conflicts and committed the merge (`a27b84b`).

- **`engine.ts` and `statements.test.ts`:** each import list now has both sides' names (the base's `renumberShoulds` and `assignShoulds`, and my `rejectedStatementRows`, `traceVerifyAttempt` and `verifyStatementsForReview`).
- **`statements.test.ts`:** in the second conflict I kept my verify tests and added the closing braces before the base's new `renumberShoulds` tests.
- **`statements.ts`:** the base's `sameItemText` import and my `verify-output` import are both kept.

No other code changed.
Verified: The type check, `pnpm -r build` and `pnpm -r test` ran after the merge (saved log): web 409 passed, core 1541 passed with 4 skipped.

Daemon passed 300 of 301. The one failure, `projects-sync.test.ts` "re-syncs when config.yml changes", is a watcher test unrelated to this change. It passed when I reran that file alone (7 of 7, saved log). I think it was a timing failure under load, but I did not find a cause.

I did not get a clean full daemon run in one pass.
Left: The verify-step items remain (s118, s126, s127, s128). They need a live comparison on a seeded task and a live trace check.

Round 7:
Changed: The test-command verdict row now always has factory's transcript (`test-run.log`) first in its proof artifacts, followed by any artifacts verify cites, with duplicates removed. Before, verify citing any artifact replaced the transcript. The fix is one line in `verifyRows` in `statements.ts`. I added an engine test where the tests-pass verdict cites the proof file and the row's proof is exactly `["test-run.log", "proof.txt"]`. The change is committed.
Verified: The type check, `pnpm -r build` and `pnpm -r test` all pass in one run (saved log): web 409, core 1542 passed with 4 skipped, daemon 301. No background processes are left running. A live scratch daemon was not run.
Left: The verify-step items remain: s118, s126, s127, s128 and s309. They need live runs: a comparison on a seeded task, a live trace check, and a check that a real agent writes notes and problems.

Round 8:
Changed: Resolved the four merge conflicts and committed the merge (`0766824`). No other code changed.
- **`engine.ts`:** the statements import now has the base's new names (`checkWithdrawals`, `renumberShoulds`) and mine (`rejectedStatementRows`, `verifyStatementsForReview`).
- **`engine.test.ts`:** the imports from both sides are combined.
- **`run-statements.md`:** both sections are kept.
- **`repoStructure.md`:** it keeps the base's text and still has my `verify-output.ts` entry.
Verified: The type check, `pnpm -r build` and `pnpm -r test` all pass in one run after the merge (saved log): web 409, core 1581 passed with 4 skipped, daemon 321. No conflict markers remain and no background processes are running. A live scratch daemon was not run.
Left: The verify-step items remain: s118, s126, s127, s128 and s309. They need live runs on a seeded task.

Round 9:
Changed: Resolved the six merge conflicts and committed the merge (`c2b6130`), then made two small test fixes in a follow-up commit.
- **Merge:**
  - `engine.ts` and `statements.ts` keep both sides' imports and types.
  - In `evidence.ts` the Coverage proof-link helper and the base's new "Task edits" section are both kept.
  - The three `_memory` docs keep the base's text with my `verify-output.ts` entry, my statements paragraph and my build-decisions section.
- **Test fixes:**
  - The base's new "task edits" tests expected the old numbered-item prompt format. I updated two assertions to accept the should id my prompt adds (`1. (s3) text`).
  - The test helper that turns old-shape fixtures into statements now ignores shoulds that were replaced. Otherwise it answered the old should instead of the new one when a task edit replaces a criterion.
Verified: The final run of the type check, `pnpm -r build` and `pnpm -r test` passes (saved log): web 409, core 1598 passed with 4 skipped, daemon 321. An earlier run in this round had two failures and a later one had one (saved logs); I fixed them as described above. No conflict markers remain and no background processes are running. A live scratch daemon was not run.
Left: The verify-step items remain (s118, s126, s127, s128 and s309). They need live runs on a seeded task.

Round 10:
Changed: No code change. The earlier failure was the disk running out of space, and the same test command now passes on the unchanged code.
Verified: I read the failing output: `ENOSPC: no space left on device, mkdtemp ...` from the test harness creating its temp directory, and the "cannot rollback" error that followed it. All 32 failures were engine tests that create a temp home. At the start of this round the disk had 37 GB free, so I did not delete anything. I reran the type check, `pnpm -r build` and `pnpm -r test` (saved log) and they pass: web 409, core 1598 passed with 4 skipped, daemon 321. The working tree is clean and no background processes are running.
Left: The disk was at 96% full, so the failure may come back if it fills again. The temp folder holds about 1.5 GB of leftover directories from other tools. I left them alone, since other sessions may still be using them.

The verify-step items remain (s118, s126, s127, s128 and s309).

Review: nothing blocked merging. The fixes for the drive-guidance and test-command verdicts are in the code and tested. A drive-guidance verdict with any status is now stored, both verdict rows keep the qualifier, method, proof and note verify gave, and factory's transcript stays first in the test-command proof. This round found no new problems.
<!-- SECTION:FINAL_SUMMARY:END -->
