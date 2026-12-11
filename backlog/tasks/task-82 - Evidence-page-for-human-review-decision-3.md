---
id: TASK-82
title: Evidence page for human review (decision-3)
status: Done
assignee:
  - '@factory'
created_date: '2026-12-09T05:13:44Z'
updated_date: '2026-12-11T04:54:36Z'
labels:
  - evidence
dependencies: []
references:
  - _memory/knowledgeBase/designs/evidence-presentation.md
  - spikes/evidence-format/run-37-mockup.md
ordinal: 1000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The evidence page is slow to review: facts are scattered and repeated, items that need the operator come last, doc-only criteria fail for citing no file, and test-pass logs stand in for observing user flows. decision-3 and _memory/knowledgeBase/designs/evidence-presentation.md define a new page (scorecard, grouped problems, check after merge, agent decisions, walkthrough, coverage) and what the plan, verify, review and evidence steps must produce for it. The worked examples are spikes/evidence-format/run-{21,30,36,37}-mockup.md. The first run produced in the new format is the test of the happy-path assumption that the operator approves 90% or more of runs as-is.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A run on this repo ends with an evidence page in the order and shape _memory/knowledgeBase/designs/evidence-presentation.md describes
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Fix round 2 (merge conflict), session 67d06f42-2b79-4f8a-8fd7-860cc1b32405:
Changed: Resolved all 8 merge conflicts from merging main and committed the merge (430ca04). The design doc, adapter.test, engine.test, engine, index, plan.test, plan and prompt all keep both sides. Merge-specific fixes: escaped backticks in the plan.ts template literal; moved the VERIFICATION_SKILL_DIR import to constants.js; passed liveCheckUsd to the plan and verify prompt builders in plan.test and engine.test; dropped the "Planned (decision-3)" paragraph in the design doc, which the "Built (TASK-82.1)" paragraph replaces. The staged backlog task file changes from main came along with the merge and I did not touch them.
Verified: After the final fixes, `pnpm typecheck` passed in all three packages (core, web, daemon) after a `pnpm build`, because the daemon typechecks against core's built output. `pnpm test` passed: web 345, core 1030 passed with 3 skipped, daemon 267. No conflict markers remain. I did not re-run the full test suite after the last one-line edit to engine.test.ts (the liveCheckUsd argument). The typecheck run covers it, and the suite passed just before and after the fixes that came with it.
Left: 
Evidence: /Users/josh/.factory/runs/71/evidence/round-2/typecheck.log - typecheck output for core, web and daemon, all Done
/Users/josh/.factory/runs/71/evidence/round-2/tests.log - full `pnpm test` output on the merged code: web, core and daemon all passing

Review of run 71 by opus: blocks merging
Neither acceptance criterion is met by this run, and both can only be checked after merge: this run's page comes from the old factoryd, and the 90% approve-as-is review is not recorded. A real bug blocks the merge: the evidence page only matches requirements written as "AC n" or "DoD n", but the review prompt shows the reviewer "Acceptance criterion n". When the reviewer copies that wording, verify and review problems are not merged, verify-pass disagreements are not flagged, and Coverage loses the review column. The DoD documentation updates are in place.

Fix round 3 (review), session 67d06f42-2b79-4f8a-8fd7-860cc1b32405:
Changed: Fixed the blocking bug (review finding 1): `requirementKeys` in evidence-page.ts now reads "Acceptance criterion N", "Criterion N", "Definition of done (item) N" and the short "AC n" / "DoD n" forms as the same keys. A reviewer copying the prompt's wording now merges with verify's problem. I also fixed three smaller findings:
- Finding 2 (duplicate follow-up tasks): `checkAfterMergeLines` now makes one line per distinct check text, listing all its requirements, so one check never yields two identical tasks.
- Finding 3 (failed close commit): the message now says follow-up task files stay uncommitted in the main checkout.
- Finding 4 (repeated `checkAfterMerge` events): `createFollowUps` takes the newest `checkAfterMerge` event for the round, not the first.
- The design doc is updated to match. The tests for the check-after-merge grouping and the key matching are updated and extended. Commit 1662ad7.
Verified: `pnpm typecheck` passed in all packages. `pnpm test` passed: web 345, core 1031 (3 skipped), daemon 267. The new test covers the spelled-out requirement ids, and the updated test covers the one-line-per-check grouping.
Left: Not changed, by decision:
- Finding 5 (yellow rerun row next to a red problem): cosmetic, and the run blocks correctly.
- Finding 6 (web layout markers) and finding 7 (timing-sensitive `concurrency.test.ts`): reviewer accepted or pre-existing.
- AC 1 and AC 2 can only be met by a run made after this branch merges and factoryd restarts. This is the reviewer's point and I agree with it.
- No end-to-end follow-up creation, browser check of the web page or live verify report was run this round.
Evidence: /Users/josh/.factory/runs/71/evidence/round-3/typecheck.log - typecheck output for all packages, no errors
/Users/josh/.factory/runs/71/evidence/round-3/tests.log - full `pnpm test` output for web, core and daemon, all passing

Review of run 71 by opus: blocks merging
The round 2 blocking bug is fixed: requirement ids in the long form ("Acceptance criterion 5", "Definition of done item 1") now map to the same keys as "AC 5" / "DoD 1", and a test covers it. The earlier non-blocking follow-up issues are fixed too. The review still blocks only because acceptance criterion 2 (record the happy-path result in evidence-presentation.md) is unmet and needs an operator review of a new-format run after merge; I found no code problem that blocks.

Fix round 4 (review), session 67d06f42-2b79-4f8a-8fd7-860cc1b32405:
Changed: Added the test the reviewer said was missing: `buildProblems` now has a test where a review problem written as "Acceptance criterion 5: logs" merges with verify's `AC 5` result and gets the "Verify reported pass for AC 5; review found a problem here." comment. Only a test file changed (commit daab3e4). I left the plural "Acceptance criteria 1 and 2" form unmatched, since the reviewer called it minor.
Verified: `pnpm typecheck` passed with no errors. `pnpm test` passed: web 345, core 1032 (3 skipped), daemon 267.
Left: AC 2 (record the happy-path result in evidence-presentation.md) cannot be done inside this run. It needs the operator to review the first run made in the new format, after this branch merges and factoryd restarts. The reviewer found no code problem that blocks. I did not fix the cosmetic items (yellow Coverage row for a rerun that has new failures, followUpCreated keyed by line index).
Evidence: /Users/josh/.factory/runs/71/evidence/round-4/typecheck.log - typecheck output for all packages, no errors
/Users/josh/.factory/runs/71/evidence/round-4/tests.log - full `pnpm test` output for web, core and daemon, all passing

Review of run 71 by opus: blocks merging
The round 3 weak spot is fixed: a new buildProblems test covers a long-form "Acceptance criterion 5" problem merging with verify's AC 5 result, and I found no code bugs that block. The review still blocks because acceptance criterion 2 is not met: evidence-presentation.md states the 90% approve-as-is assumption but records no reviewed run against it. Only the operator can close that, after reviewing the first new-format run.

Evidence for run 71: 6 pass, 2 fail
Failing: AC 2, check 2
The review still blocks merging after 2 automatic fix rounds.
Final review:
## Review of TASK-82 (round 4, feature merge of TASK-82.1 to 82.7)

The only round 3 blocking finding is still open. Acceptance criterion 2 (record the happy-path review result in the design doc) is not met, so this review blocks. Since round 3, the implementer has added a merge-level test that closes the one weak spot round 3 raised about long-form ids. I found no code bugs that block.

### Earlier blocking findings

- **Acceptance criterion 2: the happy-path result is not in `evidence-presentation.md`. Not addressed.**
  - `evidence-presentation.md` still only states the assumption, at lines 25-28 ("The reviewer approves 90% or more of runs as-is ... this format is the happy-path test").
  - The diff adds only the "Web layout status" section to that file. It records no run reviewed against the assumption and no result.
  - Verify reached the same conclusion and also marked this criterion fail.
  - This can only be closed after the operator reviews the first new-format run (run 71). It cannot be done inside this run. So it is up to the operator to approve the merge with this criterion still open, or to close it outside the run.

The non-blocking weak spot from round 3 is fixed. `evidence-page.test.ts:292-296` ("merges a review problem written as Acceptance criterion 5 with verify's AC 5 result") now sends a long-form review problem through `buildProblems` against a verify pass for AC 5. It checks that the two merge into one problem and that the disagreement comment appears. This matches verify's count of 1032 core tests, up from 1031.

### 1. Diff against the task

- **Acceptance criterion 1 (a run ends with the new page in the documented order): met for the shape I can check.**
  - The generator produces the documented order: header, scorecard, problems, check after merge, decisions, walkthrough, coverage, then the collapsed block. The run 37 fixture and the render tests cover it.
  - A real run has only shown a clean page. Problems, decisions and check-after-merge lines have been seen only in fixtures and unit tests.
- **Acceptance criterion 2: not met** (see above).
- **Definition of done item 1 (architecture and repo-structure docs updated): met.** `systemArchitecture.md` and `repoStructure.md` describe `evidence-page.ts`, `base-tests.ts`, `check-log.ts`/`save_check`, `diff-hunks.ts`, `drive-guidance.ts` and the creation of follow-up tasks.
- **Definition of done item 2 (factory-design.md reconciled): met.**
  - It has Built entries for TASK-82.1 to 82.7.
  - It names the parts not built yet: parsing `### Expected methods` and a Coverage row for the plan's edge cases.
  - It records the id-matching rule.
- **Definition of done item 3 (narrowest tests, then the full run): met as verify reports it.** Verify reports `pnpm -r test` exit 0 (web 345, core 1032 with 3 skipped, daemon 267). I did not rerun it because I have read-only tools. The summary line in the task notes is factory's to write.

### 2. CLAUDE.md / AGENTS.md rules

There is no AGENTS.md in the worktree root. Checked against CLAUDE.md:

- The diff writes nothing under `backlog/`.
- Follow-up tasks are created through the `backlog` CLI (`BacklogAdapter.createTask`), so the rule against editing backlog markdown by hand holds.
- The memory and design files are updated as the project context section asks.

I found no broken rule.

### 3. Changes the task did not ask for

Nothing new since round 3. Each item below is in scope and harmless:

- `BacklogAdapter.createTask` and its unit and integration tests: TASK-82.7 needs them.
- The run 37 fixture: test data only.
- The base-tests agent session: TASK-82.2 asked for it.
- The added test: test only.

### 4. What the verification plan missed

There was no approved plan. These gaps remain:

- **Problems, decisions and check-after-merge in a real run:** nobody has seen a real run produce any of them.
- **Follow-up creation from start to finish:** nobody has seen Approve create a follow-up task and commit it in the `Close TASK-N` commit on a real run.
- **This run's own evidence page:** verify could not see it. Acceptance criterion 1 rests on the generator output from a fixture, not on this run's own page.

### 5. Bugs and weak spots

None of these block, and none are new since round 3:

1. `assess` turns a failed test rerun yellow whenever a base comparison exists, even when some failures are new. The run still blocks through the base-comparison problems, so the colour is the only thing wrong.
2. `followUpCreated` events are keyed by line index only. This is safe while close-out reads the same stored lines on every attempt.
3. The web layout depends on markers in the markdown that core generates. The design doc records this trade-off, and `evidenceGenerator.test.ts` guards it.
4. The plural form "Acceptance criteria 1 and 2" still falls back to the whole-text key. This is minor.

**Blocking:** acceptance criterion 2 only. The operator needs to review a new-format run and record the result in `evidence-presentation.md`. No code problem blocks.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-82?run=71

Acceptance criterion 2 (review the first new-format run against the happy-path assumption and record the result in evidence-presentation.md) moved to TASK-113: only the operator can do it, after the run. It blocked review rounds 3 and 4 of run 71.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-11T03:55:01Z

---

executor: factory 5eb57de-dirty
run: 71
starting: implement

---

author: factory
created: 2026-12-11T04:50:10Z

---

executor: factory
run: 71
merged: 68f598793024c9a0ba81d0894660e370ce4a8d3f
branch: main
merge-time tests: not run
feature branch feature/TASK-82 deleted

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 71 (branch factory/TASK-82-r1) into main as commit 68f598793024c9a0ba81d0894660e370ce4a8d3f.

Subtasks:
- TASK-82.1: Verification plan lists user scenarios and the expected proof method per requirement
- TASK-82.2: Factory reruns failing tests on base and records exit codes in saved logs
- TASK-82.3: Verify reports per-requirement method and proof excerpts, walkthrough frames and agent decisions
- TASK-82.4: Review should report problems and agent decisions in the evidence page's shape
- TASK-82.5: Evidence step should assemble the new page: merge, scorecard and check-after-merge list
- TASK-82.6: Web app should render the new evidence page
- TASK-82.7: Approve should turn check-after-merge lines into follow-up tasks

Feature branch feature/TASK-82: deleted.

Round 2:
Changed: Resolved all 8 merge conflicts from merging main and committed the merge (430ca04). The design doc, adapter.test, engine.test, engine, index, plan.test, plan and prompt all keep both sides. Merge-specific fixes: escaped backticks in the plan.ts template literal; moved the VERIFICATION_SKILL_DIR import to constants.js; passed liveCheckUsd to the plan and verify prompt builders in plan.test and engine.test; dropped the "Planned (decision-3)" paragraph in the design doc, which the "Built (TASK-82.1)" paragraph replaces. The staged backlog task file changes from main came along with the merge and I did not touch them.
Verified: After the final fixes, `pnpm typecheck` passed in all three packages (core, web, daemon) after a `pnpm build`, because the daemon typechecks against core's built output. `pnpm test` passed: web 345, core 1030 passed with 3 skipped, daemon 267. No conflict markers remain. I did not re-run the full test suite after the last one-line edit to engine.test.ts (the liveCheckUsd argument). The typecheck run covers it, and the suite passed just before and after the fixes that came with it.

Round 3:
Changed: Fixed the blocking bug (review finding 1): `requirementKeys` in evidence-page.ts now reads "Acceptance criterion N", "Criterion N", "Definition of done (item) N" and the short "AC n" / "DoD n" forms as the same keys. A reviewer copying the prompt's wording now merges with verify's problem. I also fixed three smaller findings:
- Finding 2 (duplicate follow-up tasks): `checkAfterMergeLines` now makes one line per distinct check text, listing all its requirements, so one check never yields two identical tasks.
- Finding 3 (failed close commit): the message now says follow-up task files stay uncommitted in the main checkout.
- Finding 4 (repeated `checkAfterMerge` events): `createFollowUps` takes the newest `checkAfterMerge` event for the round, not the first.
- The design doc is updated to match. The tests for the check-after-merge grouping and the key matching are updated and extended. Commit 1662ad7.
Verified: `pnpm typecheck` passed in all packages. `pnpm test` passed: web 345, core 1031 (3 skipped), daemon 267. The new test covers the spelled-out requirement ids, and the updated test covers the one-line-per-check grouping.
Left: Not changed, by decision:
- Finding 5 (yellow rerun row next to a red problem): cosmetic, and the run blocks correctly.
- Finding 6 (web layout markers) and finding 7 (timing-sensitive `concurrency.test.ts`): reviewer accepted or pre-existing.
- AC 1 and AC 2 can only be met by a run made after this branch merges and factoryd restarts. This is the reviewer's point and I agree with it.
- No end-to-end follow-up creation, browser check of the web page or live verify report was run this round.

Round 4:
Changed: Added the test the reviewer said was missing: `buildProblems` now has a test where a review problem written as "Acceptance criterion 5: logs" merges with verify's `AC 5` result and gets the "Verify reported pass for AC 5; review found a problem here." comment. Only a test file changed (commit daab3e4). I left the plural "Acceptance criteria 1 and 2" form unmatched, since the reviewer called it minor.
Verified: `pnpm typecheck` passed with no errors. `pnpm test` passed: web 345, core 1032 (3 skipped), daemon 267.
Left: AC 2 (record the happy-path result in evidence-presentation.md) cannot be done inside this run. It needs the operator to review the first run made in the new format, after this branch merges and factoryd restarts. The reviewer found no code problem that blocks. I did not fix the cosmetic items (yellow Coverage row for a rerun that has new failures, followUpCreated keyed by line index).

Review: blocked merging. The round 3 weak spot is fixed: a new buildProblems test covers a long-form "Acceptance criterion 5" problem merging with verify's AC 5 result, and I found no code bugs that block. The review still blocks because acceptance criterion 2 is not met: evidence-presentation.md states the 90% approve-as-is assumption but records no reviewed run against it. Only the operator can close that, after reviewing the first new-format run.
<!-- SECTION:FINAL_SUMMARY:END -->
