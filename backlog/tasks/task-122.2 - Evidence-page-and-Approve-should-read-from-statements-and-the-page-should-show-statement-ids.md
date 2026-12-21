---
id: TASK-122.2
title: >-
  Evidence page and Approve should read from statements, and the page should
  show statement ids
status: Done
assignee:
  - '@factory'
created_date: '2026-12-14T01:14:34Z'
updated_date: '2026-12-14T06:18:23Z'
labels:
  - engine
  - evidence
  - web
dependencies:
  - TASK-122.1
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 119000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The page and the Approve tick are built from the verify and review reports and from `evidence_results`, which stores only pass or fail and is rewritten by every evidence step. Later steps need one source, and the operator and agents need ids they can see and cite. See 'Shoulds', 'Storage' and build step 1 in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 For a run that has statement rows, evidence.md is rendered from the rows and has the same sections and content as the report-based page for the run 37 fixture, apart from the ids
- [x] #2 Each problem, decision and coverage row on the page shows its statement id
- [x] #3 Each should has one effective status per round: verify's verdict, unless factory or review disagreed with it
- [x] #4 Approve ticks a task item only when its should's effective status is a plain pass and the item's text is unchanged; a qualified pass is not ticked
- [x] #5 New runs no longer write `evidence_results`; a run with no statement rows is still rendered and approved by the old path
- [x] #6 The web app's task page shows the evidence layout (scorecard, problem blocks, walkthrough frames, coverage) for a run rendered from rows, checked in a scratch factoryd
- [x] #7 Tests cover rendering from rows, the effective status rule and the Approve tick
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 83 verification plan

### Implementation plan

Summary of the approach: keep every row writer from TASK-122.1 and add what the page needs. Rows get extra `data` fields so nothing is parsed out of body text. Then rebuild the page's existing input types from rows and reuse the existing renderer. Ids are the only addition to the page. Approve reads an effective status computed from rows. Runs with no should rows go through the old code unchanged.

1. Effective status (new `packages/core/src/engine/effective-status.ts`, or inside statements.ts). Add `effectiveStatuses(statements, round)`, returning one entry per should of the round, keyed by should ref. Rule:
   - Take verify's verdict on that should in the round. That is the verdict authored `verify:*` whose `replyTo` contains the should's ref.
   - If a verdict by factory or review in the same round replies to the should (or to verify's verdict) with a status that is not a met status, and verify's status was a met status (`CLAIMS_MET`), the effective status is `not met`. Keep the winning verdict's ref so the page can cite it.
   - With no verify verdict, the status is `not reported`.
   - Define "plain pass" as exactly `pass`. `qualified pass` counts as met but is never ticked.
   - Put the status strings and author prefixes in constants.ts; no inline literals.

2. Make the rows carry what the page needs (statements.ts, with tests updated). Today's rows lose the review problem's group, its requirement list, expected/actual/comments/proposed fix as separate fields, a decision's requirement and context, the walkthrough scenario spec and step text, and factory's judged proof. Add them to `data` and leave `title`/`body` as they are.
   - Verify verdicts:
     - A criterion verdict gets `{source, number, qualifier}`.
     - A check verdict gets `{check: name, qualifier}`.
     - A walkthrough verdict gets `{scenario, spec, step, text}` next to the existing fields.
   - Review problems get `{group, requirements, expected, actual, comments, proposedFix, checkAfterMerge}`. Factory-derived problems get the same plus `afterMerge`.
   - Choices get `{requirement, context}`.
   - Factory writes one judged verdict per task item and per check, replying to the should. Its status is the stored pass or fail, and `data` holds `{artifacts (the valid ones, as relative paths), note, proofRejected: 'no proof'|'empty log'|null, hunksAccepted}`.
   - The existing "proof was rejected" failing verdict becomes the fail case of the judged verdict.
   - For a walkthrough step whose frame `checkWalkthrough` dropped, factory writes a verdict with `not reported` replying to nothing. `data` holds the scenario, step and reason. The frame check and the new verdict's `data` are the source for the page's Not observed text.
   - Decide row count: this adds one factory row per item and check each round (about 10 to 30). Mention it in the design doc's size paragraph.

3. Render from rows. Add `packages/core/src/engine/evidence-from-rows.ts` with `pageFromStatements(statements, round)`, which rebuilds the existing page types, and a render entry point `renderEvidenceFromStatements(input, statements)`.
   - Build a report-shaped view (criteria, checks, testRun, walkthrough, decisions) and `results` (`PageResult`: judged pass/fail, valid artifacts, note) from the verify and factory verdicts.
   - Build the review's problems and decisions from review-authored rows.
   - Pass the factory's own problem rows to `buildProblems` as the derived list, so they are not derived a second time. A small refactor of `buildProblems` in evidence-page.ts: split out the merge-and-sort part so it takes the derived list as an argument. Keep the existing function behaving identically.
   - Add `ids: string[]` to `PageProblem`. When a factory problem folds into a review problem, `mergeProblem` unions the ids. Add `id` to `PageDecision`. Add `id` (the should's ref) to `CoverageRow`. Rows built from reports leave these empty, so the old path renders exactly as today.
   - Coverage status words come from the effective status plus the judged data. A met verify status with `proofRejected` renders as today's "pass, proof not accepted".
   - Add the ids to the markdown in `evidence.ts`:
     - Problem line: after the bold title, as `` `s12` ``, then the existing dot separator and requirements. The dot and the bold title must stay first, because the web app's `startsProblem` needs a leading dot followed by a STRONG.
     - Decision bullet: after the bold text.
     - Coverage table: a new first column `Id`, or the id appended to the Requirement cell. Do not put it in a cell that begins with a severity dot.
     - A merged problem lists every id it folded.
   - Do not touch the other sections or the web layout markers.

4. Wire it into the evidence step (engine.ts `runEvidence`, about lines 2952 to 3047).
   - Keep the in-step work as it is (captures, `buildEvidenceResults`, `checkWalkthrough`, the notes append, `setStatus`).
   - When the run has should rows (use the existing `hasShoulds`-style store check near store.ts:1034, or the `shouldRefs` list), skip `store.replaceEvidenceResults`. Otherwise keep the old call and the old render.
   - The rows commit with the step's done transaction through the existing `record` callback, so render evidence.md after `this.step` returns, from `store.listStatements(runId, {round})`.
   - Close the crash gap: the early return at the top of `runEvidence` (a done evidence step already exists) must also write evidence.md if the file is missing. Alternatively write the file inside the done-callback path. Pick one and test it.
   - Round 1 writes evidence.md in the evidence folder. Later rounds write the round folder file and the bundle file, so `writeBundleEvidence` renders from rows too.
   - Leave the check-after-merge event payload computed as today. Note this in the task, because it still comes from the report path.

5. Approve (merge.ts and engine.ts about line 2763).
   - Add `passedItemNumbersFromStatements(statements, task, round)`. It ticks an item only when its should (from `data.source`/`data.number`) has effective status exactly `pass` in the run's final round, and the task item at that number still has text equal to the should's title.
   - In the close path, use it when the run has should rows. Otherwise keep `passedItemNumbers(store.listEvidenceResults(...))`.
   - Keep `listEvidenceResults` and the daemon's `evidenceResults` response field for old runs.

6. Tests, run narrowly first: `export PATH="$HOME/.asdf/shims:$PATH"; pnpm --filter @factory/core test -- statements evidence merge engine` (check the actual package name in packages/core/package.json).
   - effective status: verify pass, factory fail on the same should gives not met; qualified pass stays qualified; no verdict gives not reported; round isolation.
   - rendering from rows against the run 37 fixture. Build rows with `shouldRows`/`verifyRows`/`reviewRows`/`factoryRows`, assign refs as the store would, render from rows, strip the id tokens, and compare with the report-based render for the same input. Assert every problem, decision and coverage row has an id.
   - Approve tick: a pass is ticked; a qualified pass, a factory-disagreed pass and an item whose text changed are not.
   - Engine: a run with should rows writes no `evidence_results` rows. A run with no should rows still writes them, renders the old page, and ticks through the old function.
   - Update `engine.test.ts` and `store.test.ts` expectations that assume `evidence_results` is always written.

7. Docs. Update `_memory/basicTruths/systemArchitecture.md` (evidence step and Approve now read statements, `evidence_results` only for old runs) and `repoStructure.md` (new files). In `_memory/knowledgeBase/designs/run-statements.md` change the Status line and the "Not built yet" bullet under Build decisions, and record the row-data decisions with the rejected alternative (parsing text out of the body). Do not create a Backlog decision record.

8. Finish with `pnpm -r build`, then the full `pnpm -r test` once, and paste the summary line in the task notes.

### Verification plan

Overall: automated tests carry the rules (effective status, row rendering, tick). One live check in a scratch factoryd carries the user-visible result. No existing screenshot or fixture is a substitute for the live run, because the task page needs a run that actually wrote statement rows.

### Scenarios

1. **Fresh run renders from rows** (spec: a new run's evidence page is built from statement rows and shows ids).
   1. Launch with `$S/launch.sh` (verify-factory skill), then `$S/doctor.sh`.
   2. Seed the plain task with `$S/seed-agent-task.sh plain`.
   3. Approve the plan with `factory approve <run>` or the `Approve plan` button.
   4. Wait for `awaiting-human`.
   5. Open `/p/vf-demo/t/<TASK>` with `$S/drive.py snap ... --focus` on the Evidence region.
   6. Confirm that the scorecard, problems (if any), decisions, walkthrough and coverage show, and that each problem, decision and coverage row has an id like `s7`.
   7. Read `sqlite3 -readonly <home>/state.db "select count(*) from evidence_results; select ref, kind from statements"` and confirm `evidence_results` has 0 rows for the run and the statements exist.
2. **Approve ticks only plain passes** (spec: Approve ticks an item only for a plain pass with unchanged text).
   1. Continue the run from scenario 1 and approve the merge (second approval).
   2. Read the task file in the scratch project's `backlog/tasks/` and compare each criterion's `[x]` with the verify verdict statuses in the statements table. A qualified pass stays unticked.
3. **Old-path run** (spec: a run with no statement rows still renders and approves the old way). Covered by the engine test and a render test with no should rows; a live pre-table run cannot be made without writing to the database, which the skill forbids.
4. **Error and empty cases.**
   1. Verify report missing or invalid: the page still renders, with factory's "did not report" problem and its id.
   2. A task with no criteria: no coverage rows, no crash.
   3. A review that raises nothing: no Problems section.
   4. A later round: the round-2 `evidence.md` and the bundle file render from that round's rows only.

### Checks by criterion and definition-of-done item

- Acceptance criterion 1 (same sections and content as the report-based page, run 37 fixture): a test renders the run 37 fixture both ways and compares them after the id tokens are removed. It must also pass for a round-2 input.
- Acceptance criterion 2 (ids on problems, decisions and coverage rows): the same test asserts an id on every such row. The live page's `evidence.md` and a screenshot show them. Ids that came from merged problems list all merged ids.
- Acceptance criterion 3 (one effective status per round): tests for verify's verdict standing, the factory or review disagreement giving not met, a qualified pass staying qualified, no verdict giving not reported, and two rounds not leaking into each other.
- Acceptance criterion 4 (Approve tick): unit tests on `passedItemNumbersFromStatements` for a pass, a qualified pass, a disagreement, changed item text and a removed item. Live: read the task file after merge in scenario 2.
- Acceptance criterion 5 (no `evidence_results` for new runs; old path intact): an engine test counts `evidence_results` rows for a run with shoulds (0) and a run without (non-zero, old render, old tick). Live: the sqlite count from scenario 1.
- Acceptance criterion 6 (web app shows the layout for a run rendered from rows, in a scratch factoryd): observed with `drive.py snap /p/vf-demo/t/<TASK> ... --focus` on the Evidence region. Check for severity-dot spans, problem blocks with the reply slot, and walkthrough figures. With the plain seed task, check that the markdown also keeps the dot-then-bold problem line shape, which the web layout depends on. Keep the `-full.png`, the ARIA snapshot and the `/api` response for the run's evidence file. Also run `pnpm --filter` for the web package's evidence tests unchanged, since the markdown the web reads changes.
- Acceptance criterion 7 (tests): the tests above, plus a summary of which files cover rendering, the effective status and the tick.
- Definition of done 1 (basicTruths): read the diff against `systemArchitecture.md` and `repoStructure.md` and confirm the updates (or a recorded reason).
- Definition of done 2 (design reconciliation): read `run-statements.md` and confirm the Status line, the "Not built yet" bullet and the new row-data decisions are updated, and that a note about it is in the task notes.
- Definition of done 3 (tests): run the narrowest tests first (statements, evidence, merge, engine, store tests in packages/core), then `pnpm -r test` once at the end. Paste the summary line.

### Edge cases to watch

- A factory problem and a review problem naming the same requirement: one block, ids merged.
- A walkthrough frame that factory drops: the page shows Not observed with the reason, from the factory row.
- A check verdict (no should): coverage still lists it, with its id.
- A task item whose text changed after verify: not ticked.
- Crash between the done transaction and the file write: evidence.md is still written on the next pass.

### Nearby features to re-check

The board's evidence panel and the `Check after merge` follow-up task creation (still from the old payload), the notes appended by the evidence step, the test-rerun/base-comparison section, round-2 bundle files, `evidenceResults` in the daemon response for an old run, and the web evidence tests in packages/web.

### Live check cost

One agent run through the verify-factory `plain` seed costs about $0.22, capped at $0.50 by the scratch config; no second agent run is planned. That is within the $2 allowance. If verify wants a second round to exercise round-2 rendering, the total stays at or below $1.00; this is optional and covered by tests otherwise.

### Expected methods

- Acceptance criterion 1: test.
- Acceptance criterion 2: test, and observed (page screenshot and evidence.md in the scratch run).
- Acceptance criterion 3: test.
- Acceptance criterion 4: test, and observed (task file after the live merge).
- Acceptance criterion 5: test, and observed (sqlite count on the scratch run).
- Acceptance criterion 6: observed (headless Playwright via the verify-factory skill: `launch.sh`, `seed-agent-task.sh plain`, `drive.py snap`, `cleanup.sh`).
- Acceptance criterion 7: read (the test files) and test (they pass).
- Definition of done 1: read.
- Definition of done 2: read.
- Definition of done 3: test.

<!-- factory:end run 83 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 24395343-0401-4ca9-8b84-d9e8f3904cb4:
Changed: The evidence page and Approve now read from statement rows for any run with should rows.
- Rows carry the page's fields in `data` (verify item or check, method, qualifier and walkthrough details; review and factory problem fields; choice requirement and context).
- Factory writes a judged verdict per task item and per check, and a not-reported verdict for each walkthrough frame it drops. The old "proof rejected" verdict is now the fail case of the judged verdict.
- New `effective-status.ts` gives one status per should and round: verify's verdict unless factory or review disagreed, then `not met`. A qualified pass stays qualified, and no verify verdict gives `not reported`.
- New `evidence-from-rows.ts` has `pageFromStatements` and `renderEvidenceFromStatements`. `buildProblems` is split into `mergeProblems`, which takes the derived list. `evidence.md` shows ids after the bold problem title, after a decision's bold text, and at the end of the coverage Requirement cell. A merged problem lists every id it folded.
- Engine: a run with should rows skips `evidence_results`, renders evidence.md (and the bundle file for rounds after the first) from the rows after the step's done transaction, and rewrites a missing evidence.md on restart.
- Approve: new `passedItemNumbersFromStatements` ticks only an effective plain `pass` whose item text is unchanged. A run with no should rows still uses the old path.
- Docs updated: `systemArchitecture.md`, `repoStructure.md`, and `run-statements.md` (status line, the "Not built yet" bullet, row-data decisions with the rejected alternative, size paragraph). `factory-design.md` needs no change because nothing deviates from it.
- Small differences from the plan: `ids` is a list on both `PageProblem` and `PageDecision`; a check's coverage row shows its factory verdict's id; verify's check-after-merge problem folds into factory's problem for the same requirement label; the check-after-merge event is still computed from the report path.
- Two commits on the branch.
Verified: - New test `evidence-from-rows.test.ts`: the run 37 fixture rendered from rows equals the report-based page once id tokens are stripped, for rounds 1 and 2. It also checks an id on every problem, decision and coverage row, merged ids, the dot-then-bold problem line, a dropped frame shown as Not observed, bundle artifact prefixes and the no-verify case.
- New test `effective-status.test.ts`: pass, factory or review disagreement, qualified pass, no verdict, round isolation, and the Approve tick (pass, qualified pass, disagreement, changed text, removed item).
- New test cases in `merge.test.ts` (a rows-based run ticks plain passes only; changed text is not ticked) and `engine.test.ts` (ids on the page, no `evidence_results` for a run with should rows, rewrite of a missing evidence.md on restart, old path when there are no should rows).
- Updated 8 existing engine tests and 2 statements tests whose expectations assumed `evidence_results` or the old row shapes. The first full core run, before those updates, had 10 expected failures; the log is saved.
- New web test: the problem block, reply slot and severity dots survive ids on the page.
- `pnpm -r typecheck` and `pnpm -r build` exit 0. `pnpm -r test` passes: web 398, core 1185 with 3 skipped, daemon 271.
- Not verified: the live scratch factoryd check (plain seed run, Evidence region snapshot, the sqlite count of `evidence_results`, the task file after merge). I left it to the verify step as the instructions say. Acceptance criterion 6 (the web app's task page showing the evidence layout, checked in a scratch factoryd) is therefore unobserved.
Left: - The live scratch-factoryd check is still to do: seed the plain task, approve the plan, snapshot the Evidence region with `drive.py snap --focus`, run the sqlite count showing `evidence_results` is empty and statements exist, approve the merge and read the task file ticks.
- The task notes should record the design-doc update (`run-statements.md`) and the full test summary line: web 398 passed, core 1185 passed (3 skipped), daemon 271 passed.
- Known limits, written in the design doc: a walkthrough scenario with no steps does not appear on a rows-based page; a frame path is shown as verify cited it, not as factory normalised it; the narrative's write-up and review prose still come from step output.
Evidence: core-tests-first-pass.log: the first core engine and store test run after the code change and before the test updates; it shows the 10 expected failures.
core-narrow-tests.log: the filtered core test run after the test updates; 49 test files pass, 1185 tests pass, exit 0.
typecheck.log: `pnpm -r typecheck`, exit 0.
build.log: `pnpm -r build`, exit 0.
full-test.log: `pnpm -r test`, exit 0, with the summary lines (web 398, core 1185 with 3 skipped, daemon 271).

Review of run 83 by opus: nothing blocks merging
The diff meets the criteria for runs that start after it is merged. I found no blocking bug. Three gaps should be settled: a run that wrote rows under the previous build (TASK-122.1) and finishes its round under this build will hit a TypeError in the rows renderer and be left with no page; review can never override verify's verdict, because review writes no verdicts; and Approve no longer ticks "not applicable" items, which the design docs do not record.

Evidence for run 83: 15 pass, 1 fail
Failing: check 6
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.2?run=83
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-14T03:22:13Z

---

executor: factory
run: 83
plan: waiting for approval

---

author: factory
created: 2026-12-14T03:25:54Z

---

executor: factory
run: 83
plan: approved by web

---

author: factory
created: 2026-12-14T03:25:57Z

---

executor: factory 6de2aaa-dirty
run: 83
starting: implement

---

author: factory
created: 2026-12-14T06:18:22Z

---

executor: factory
run: 83
merged: 8aab36a51bf0425fb9c4b828a12a47abc7e12333
branch: feature/TASK-122
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 83 (branch factory/TASK-122.2-r1) into feature/TASK-122 as commit 8aab36a51bf0425fb9c4b828a12a47abc7e12333.

Changed: The evidence page and Approve now read from statement rows for any run with should rows.
- Rows carry the page's fields in `data` (verify item or check, method, qualifier and walkthrough details; review and factory problem fields; choice requirement and context).
- Factory writes a judged verdict per task item and per check, and a not-reported verdict for each walkthrough frame it drops. The old "proof rejected" verdict is now the fail case of the judged verdict.
- New `effective-status.ts` gives one status per should and round: verify's verdict unless factory or review disagreed, then `not met`. A qualified pass stays qualified, and no verify verdict gives `not reported`.
- New `evidence-from-rows.ts` has `pageFromStatements` and `renderEvidenceFromStatements`. `buildProblems` is split into `mergeProblems`, which takes the derived list. `evidence.md` shows ids after the bold problem title, after a decision's bold text, and at the end of the coverage Requirement cell. A merged problem lists every id it folded.
- Engine: a run with should rows skips `evidence_results`, renders evidence.md (and the bundle file for rounds after the first) from the rows after the step's done transaction, and rewrites a missing evidence.md on restart.
- Approve: new `passedItemNumbersFromStatements` ticks only an effective plain `pass` whose item text is unchanged. A run with no should rows still uses the old path.
- Docs updated: `systemArchitecture.md`, `repoStructure.md`, and `run-statements.md` (status line, the "Not built yet" bullet, row-data decisions with the rejected alternative, size paragraph). `factory-design.md` needs no change because nothing deviates from it.
- Small differences from the plan: `ids` is a list on both `PageProblem` and `PageDecision`; a check's coverage row shows its factory verdict's id; verify's check-after-merge problem folds into factory's problem for the same requirement label; the check-after-merge event is still computed from the report path.
- Two commits on the branch.
Verified: - New test `evidence-from-rows.test.ts`: the run 37 fixture rendered from rows equals the report-based page once id tokens are stripped, for rounds 1 and 2. It also checks an id on every problem, decision and coverage row, merged ids, the dot-then-bold problem line, a dropped frame shown as Not observed, bundle artifact prefixes and the no-verify case.
- New test `effective-status.test.ts`: pass, factory or review disagreement, qualified pass, no verdict, round isolation, and the Approve tick (pass, qualified pass, disagreement, changed text, removed item).
- New test cases in `merge.test.ts` (a rows-based run ticks plain passes only; changed text is not ticked) and `engine.test.ts` (ids on the page, no `evidence_results` for a run with should rows, rewrite of a missing evidence.md on restart, old path when there are no should rows).
- Updated 8 existing engine tests and 2 statements tests whose expectations assumed `evidence_results` or the old row shapes. The first full core run, before those updates, had 10 expected failures; the log is saved.
- New web test: the problem block, reply slot and severity dots survive ids on the page.
- `pnpm -r typecheck` and `pnpm -r build` exit 0. `pnpm -r test` passes: web 398, core 1185 with 3 skipped, daemon 271.
- Not verified: the live scratch factoryd check (plain seed run, Evidence region snapshot, the sqlite count of `evidence_results`, the task file after merge). I left it to the verify step as the instructions say. Acceptance criterion 6 (the web app's task page showing the evidence layout, checked in a scratch factoryd) is therefore unobserved.
Left: - The live scratch-factoryd check is still to do: seed the plain task, approve the plan, snapshot the Evidence region with `drive.py snap --focus`, run the sqlite count showing `evidence_results` is empty and statements exist, approve the merge and read the task file ticks.
- The task notes should record the design-doc update (`run-statements.md`) and the full test summary line: web 398 passed, core 1185 passed (3 skipped), daemon 271 passed.
- Known limits, written in the design doc: a walkthrough scenario with no steps does not appear on a rows-based page; a frame path is shown as verify cited it, not as factory normalised it; the narrative's write-up and review prose still come from step output.

Review: nothing blocked merging. The diff meets the criteria for runs that start after it is merged. I found no blocking bug. Three gaps should be settled: a run that wrote rows under the previous build (TASK-122.1) and finishes its round under this build will hit a TypeError in the rows renderer and be left with no page; review can never override verify's verdict, because review writes no verdicts; and Approve no longer ticks "not applicable" items, which the design docs do not record.
<!-- SECTION:FINAL_SUMMARY:END -->
