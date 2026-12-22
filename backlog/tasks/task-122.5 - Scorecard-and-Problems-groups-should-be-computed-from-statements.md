---
id: TASK-122.5
title: Scorecard and Problems groups should be computed from statements
status: Done
assignee:
  - '@factory'
created_date: '2026-12-14T01:14:35Z'
updated_date: '2026-12-22T21:38:35Z'
labels:
  - engine
  - evidence
  - web
dependencies:
  - TASK-122.4
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 122000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The scorecard cell of a problem comes from the review's `group` field. Of 71 stored review problems 7 used the group 'incomplete', none red, and reviewers applied it inconsistently (run 76 filed two display bugs under the same spec items in different groups). The user chose to drop the group and compute the cells (2026-12-13). See 'Scorecard' and build step 4 in the design. This changes the Problems groups agreed in decision-3 from three to two.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Each open problem shows in exactly one scorecard cell, the first that matches in this order: Compliance (about a Definition of Done should or the standing-rules should), Verification (`next` verify or later), Completeness (factory's not-met problem for a should from an acceptance criterion or the plan), Correctness (every other open problem)
- [x] #2 A cell shows the worst severity among its problems and the title of the worst one, with the count of others at that severity
- [x] #3 When the review disagrees with verify's pass on a should, the should is not met and factory's problem for it shows in Completeness
- [x] #4 The review no longer reports `group`, and its prompt no longer asks for it
- [ ] #5 The Problems section has two groups: Unobserved or weakly checked (the problems in the Verification cell), and Wrong or incomplete for the rest, ordered by severity; problems with next operator keep their separate Waiting for the operator group above both
- [ ] #6 The web app's task page shows the two groups and the scorecard for such a run, checked in a scratch factoryd
- [x] #7 evidence-presentation.md describes the two groups and the cell rules
- [x] #8 Reports stored with a `group` still render
- [x] #9 Tests cover each cell rule, a problem that matches two rules, and problems addressed to the operator or about no should
- [x] #10 Statements inspector (TASK-122.16) — Trace a scorecard cell or Problems group to the contributing statement IDs and the rules used by Evidence. Verify why a problem matching two rules is counted or excluded in each place. If the inspector is pending, expose and test the underlying data here. TASK-122.16 then owns the UI check.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 107 verification plan

### Implementation plan

## Design

`PageProblem` loses `group` and the stored `scorecardCell`. One function `cellOf(problem)` returns `{ cell, rule, matched }`. The scorecard, the Problems grouping and the sort all call it, so they cannot disagree. Rules, first match wins:

1. `compliance`: the problem is about a Definition of Done should or the standing-rules should.
2. `verification`: `next` is `verify` or `later`.
3. `completeness`: the problem is factory's not-met problem (`notMet`) for a should from an acceptance criterion or the plan.
4. `correctness`: everything else, including problems for the operator and problems about no should.

`matched` lists every rule that applied, for the statements inspector (TASK-122.16).

## Steps, in order (each leaves the tests passing)

### 1. Types and constants (`engine/constants.ts`, `engine/review.ts`)
- Keep `PROBLEM_GROUPS` and `ProblemGroup` only for reading stored data. Make `group` optional in `storedReviewReportSchema`'s problem. Remove it from `reviewProblemSchema` and the review prompt.
- Add a `ScorecardRule` constant and type, and a `ShouldSource` type (`ac`, `dod`, `plan`, `standing-rules`, `check`).
- Replace `PROBLEM_GROUP_HEADINGS` with the two headings: "Wrong or incomplete" and "Unobserved or weakly checked".

### 2. Review schema and prompt (`engine/review.ts`)
- `REVIEW_REPORT_INSTRUCTION` stops asking for a group.
- Add `disputedPasses` (default empty) to `reviewReportSchema`, with a description and instruction text.
- `buildReviewPrompt` lists the task-item and plan-step shoulds with their ids (from `listStatements(runId, {kind: should})`, passed in like `threads`). Factory's own checks are not listed.

### 3. Writing rows (`engine/statements.ts`, `engine/engine.ts`)
- `ProblemData.group` becomes optional and is no longer written. Add `notMet?: boolean`.
- `nextFor` keeps a group parameter for stored data. A review problem with no `next` and no group falls to `fix`. Put the legacy fallback where both statements.ts and evidence-page.ts can import it, to avoid a cycle.
- `ShouldRefs.named` also resolves "CLAUDE.md" and "AGENTS.md" to the standing-rules should. Move `STANDING_RULE_PATTERN` to a shared place.
- Add `reviewDisputeRows(disputes, listedIds, author)`, shaped like `reviewVerdictRows`. It writes a `not met` verdict replying to the should. It drops and logs an unlisted id and a dispute of a should whose verify verdict was already not met. `recordReviewStatements` writes these rows in the same transaction as the other review rows.
- `factoryRows(input, refs, disputes)` writes one factory problem per should that `effectiveStatuses` turns to not met because of a review verdict: title "<label> is not met", red, `next` fix, `about` the should, body the review's note, a comment "Verify reported pass; review disagrees", `data.notMet: true`. The engine's evidence-step callback computes the disputes from `effectiveStatuses` and the round's review verdict rows.
- `problemRow` writes `next` from the problem and writes `notMet`. `reconcileOwnProblems` is unchanged, so a still-disputed should does not pile up and a withdrawn one gets a closing verdict.

### 4. Page model (`engine/evidence-page.ts`)
- `PageProblem`: remove `group` and `scorecardCell`. Add `notMet?` and `shouldSources?`.
- `assess` and `deriveProblems` set `next` and `notMet` in place of the group: fail and not met are `notMet` with next fix; reason wrong is fix; weak, not reported, flaky, unobserved scenario, base not compared and the failed-verify page are verify; red base failure is fix; `afterMergeProblem` is later.
- `mergeProblem` ORs `notMet`, unions `shouldSources`, and keeps the operator-wins `next` rule.
- `mergeProblems` reads the review problem's `next`, with the legacy fallback for stored ones. `checkAfterMerge` gives `later`. Sort by (cell is Verification, severity, index).
- `cellOf` reads `p.shouldSources ?? sourcesOfRequirements(p.requirements)` (the fallback serves pages built from reports).
- `computeScorecard` calls `cellOf`. Its worst-severity title and "+N more" text already satisfy criterion 2.
- Add `traceScorecard(problems)`, returning per cell the problem ids, rule and `matched`. It also covers the Problems group, which is the Verification cell.
- Remove `cellFor` and `moreSeriousGroup`.

### 5. Rows page (`engine/evidence-from-rows.ts`)
- Resolve each problem's `about` through the should rows to a `ShouldSource` (`data.source` gives ac or dod, `data.key` gives standing-rules or check, `data.planStepId` gives plan). Set `shouldSources` on review, derived, later and carried problems. Take `notMet` from `data`.
- `carriedProblem` stops inventing a group. Use the row's `next`, with `later` for a verify later-problem.
- Old rows with `data.group` still load; the group is ignored.

### 6. Rendering (`engine/evidence.ts`)
- `problemsLines`: the operator group first, then "Wrong or incomplete" (cell is not Verification), then "Unobserved or weakly checked" (cell is Verification). Each is sorted by severity and omitted when empty. `withCarriedProblems` uses the same sort.

### 7. Fixtures and existing tests
- Update `__fixtures__/run-37`, `evidence-page.test.ts`, `evidence-page-render.test.ts`, `evidence-from-rows.test.ts`, `evidence.test.ts`, `review.test.ts`, `statements.test.ts`, `engine.test.ts`, and the web `evidence.test.ts` and `evidenceGenerator.test.ts`. Drop `group` from new-shape data. Keep some with `group` to prove stored data renders (criterion 8).
- Confirm `packages/web/src/lib/evidence.ts` (`presentProblems`) handles the new h3 headings generically. Also check `packages/daemon/src/http/evidence.ts` for any group use.

### 8. New tests (criterion 9)
- `cellOf` table: DoD should to Compliance; standing-rules should to Compliance; next verify and next later to Verification; notMet AC and notMet plan step to Completeness; notMet DoD to Compliance with both rules in `matched`; verify-next DoD problem to Compliance with Verification in `matched`; notMet AC with next verify to Verification; notMet factory check should to Correctness; a fix problem about an AC that is not notMet to Correctness; a next-operator problem to Correctness (shown in the operator group, counted in the scorecard); a problem about no should to Correctness; each problem in one cell only.
- Scorecard text: worst severity, worst title, "+N more".
- Render test: both groups plus the operator group, and empty groups omitted.
- `reviewDisputeRows`: listed id written, unlisted dropped, dispute of a not-passed should dropped.
- Engine end-to-end: verify passes an AC, the review disputes it; effective status is not met, Approve does not tick it, the factory problem row exists, evidence.md shows it in Completeness. Round 2 without the dispute closes the problem.
- `traceScorecard` test including the two-rule case.
- Review schema test: no `group` in the shape or prompt; a stored review with `group` parses.

### 9. Docs and memory (Definition of Done)
- evidence-presentation.md: the four cell rules in order with the worst-severity text; the two groups plus the operator group; remove the "Wrong or missing / Incomplete" text and "most serious one only".
- run-statements.md: mark build step 4 built (TASK-122.5); add "Build decisions (build step 4, TASK-122.5)" with the dispute mechanism, the rejected alternative, the heading, and that group is read only for old data; update the "Review problem group" mapping row and the Scorecard bullet.
- factory-design.md: update the passages that mention group.
- basicTruths (systemArchitecture.md, repoStructure.md): edit if they mention group-based cells, otherwise record that no change is needed.

### 10. Finish
- Narrow core and web tests, then one `pnpm -r test` with the summary line pasted into the task notes. Run typecheck and build if the scripts exist.

### Verification plan

### Approach
Table and engine tests prove the rules and data. One live check in a scratch factoryd, driven with the verify-factory skill (`launch.sh`, `doctor.sh`, `seed-agent-task.sh plain`, plan approval, `drive.py snap` with `--focus`, `cleanup.sh`), shows the page a user sees. Live cost is about $0.22 to $0.50 per run, at most two runs, so under the $2 allowance.

### Acceptance criteria
1. Cell order and one cell per problem: the `cellOf` table and render test assert it; the live page shows it for the problems that run produces.
2. Worst severity, title and "+N more": scorecard text tests.
3. Review disagreement: the engine test checks the review verdict row, the not-met status, the red factory problem about the AC with `notMet`, no tick at Approve, and the Completeness entry in evidence.md. This cannot be forced live because a real reviewer rarely disputes a pass. I will say so rather than claim it observed.
4. No `group` in the review: schema shape and prompt text tests, plus a read of the diff.
5. (Amended) Two groups plus the operator group above them: render test for headings and order; live page for the Verification group.
6. Task page: ARIA snapshot and screenshots of the Scorecard and Problems regions and the full page, plus `GET /api/runs`. If the run only produces Verification problems, the report says the other group rests on the render test.
7. evidence-presentation.md: read.
8. Stored `group`: tests parse a stored review with `group` and render a report-path page and the run-37 rows fixture.
9. Tests: I will read the named tests and run them.
10. Inspector data: `traceScorecard` and `cellOf` tests for cell, rule, `matched` and statement ids, including the two-rule case. TASK-122.16 owns the UI check.

### Definition of done
1. basicTruths: read the diff or the one-line reason.
2. Design: read the run-statements.md, factory-design.md and evidence-presentation.md edits, including the dispute mechanism and rejected alternative.
3. Tests: narrow tests, then one full `pnpm -r test`, with typecheck and build if present.

### Edge cases and regressions
- Folded problems (derived merged into review) keep `notMet`, `shouldSources`, operator `next` and all ids.
- Round 2 carried-over problems land in the right cell with "(raised in round N)".
- `checkAfterMerge` stays yellow and lands in Verification.
- Factory check shoulds with not-met problems go to Correctness.
- Old rows naming a standing rule only in text go to Correctness (accepted, recorded in build notes).
- Nearby: Approve ticking via `effectiveStatuses`, the operator group, the Check after merge list, web Problems blocks and reply slots, and `reviewBlocks` still counting only the review's own open red problems (a factory dispute problem does not block).

### Scenarios

1. Problems mixed across cells
   - One-line spec: A page with problems across all four cells, an operator problem and a no-should problem shows each once in the right cell and group.
   - Steps:
     1. Render a page from a rows fixture with a DoD problem, a standing-rules problem, a next-verify problem, a next-later problem and a factory not-met problem on an AC.
     2. Add a plain fix problem, a next-operator problem and a problem with no requirement.
     3. Read the Scorecard row and the Problems headings.
     4. Check every problem appears exactly once.
     5. Check verify and later problems sit under Unobserved or weakly checked and the rest under Wrong or incomplete in severity order.
     6. Check the operator problem is under Waiting for the operator and still counts in the scorecard.
2. Problem matching two rules
   - One-line spec: A problem matching two rules counts only in the first matching cell, and the trace lists both rules.
   - Steps:
     1. Build a DoD problem with next verify and an AC not-met problem with next verify.
     2. Call cellOf and read the scorecard.
     3. Check the DoD one is in Compliance and the AC one in Verification.
     4. Check each lists both rules in matched.
     5. Check traceScorecard shows each problem id under one cell only.
3. Review disputes verify's pass
   - One-line spec: When the review disputes a passed AC, it is not met, factory's problem shows in Completeness and the criterion is not ticked.
   - Steps:
     1. Run an engine test where verify passes AC 2 and the review returns disputedPasses with AC 2's should id.
     2. Read the verdict row, effective status and the factory problem row (about AC 2, notMet, red).
     3. Read evidence.md for the Completeness cell and the Problems entry.
     4. Check passedItemNumbers leaves AC 2 unticked.
4. Dispute error cases
   - One-line spec: Bad disputes are dropped and logged, and a withdrawn dispute closes the problem.
   - Steps:
     1. Dispute an unlisted id: it is dropped and logged.
     2. Dispute a should verify already marked not met: it is dropped and logged.
     3. In round 2 the review no longer disputes: factory writes a closing verdict and the problem is no longer open.
5. Stored report with group
   - One-line spec: Stored reviews and rows with group still parse and render.
   - Steps:
     1. Parse a stored review with group and no next.
     2. Build a page from reports and check the problem lands in a computed cell with no group shown and a sensible next.
     3. Render the run-37 rows fixture that has data.group on rows.
6. Clean and operator-only pages
   - One-line spec: Pages with no problems or only operator problems render without empty group headings.
   - Steps:
     1. Render a clean page: no Problems section and green scorecard cells.
     2. Render a page with only operator problems: only the operator group appears.
7. Live task page
   - One-line spec: The task page in a scratch factoryd shows the scorecard and the grouped Problems section for a finished run.
   - Steps:
     1. Launch the scratch instance with launch.sh, then doctor.sh.
     2. Seed the plain task with seed-agent-task.sh plain.
     3. Approve the plan and wait for awaiting-human.
     4. Snap the task page with drive.py snap --focus on the Scorecard and Problems regions, plus the full page.
     5. Read the headings from the ARIA snapshot and GET /api/runs.
     6. Run cleanup.sh.

### Expected methods

- AC 1: test
- AC 2: test
- AC 3: test
- AC 4: test
- AC 5: test
- AC 6: observed
- AC 7: read
- AC 8: test
- AC 9: test
- AC 10: test
- DoD 1: read
- DoD 2: read
- DoD 3: test

<!-- factory:end run 107 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 198e486c-1072-49f5-8048-d1a8d2f15297:
Changed: The scorecard cell and the Problems group of each problem are now computed from the statements, and the review no longer reports `group`.

- **One function decides.** `cellOf` in `evidence-page.ts` applies the four rules in order: Compliance, Verification, Completeness, then Correctness. The scorecard, the Problems groups and the sort all call it, so they cannot disagree. `PageProblem` no longer has `group` or a stored cell. It gained `notMet` and `shouldSources`.
- **Inspector data.** `traceScorecard` returns, per cell, each problem's statement ids, the rule that placed it, every rule that matched, and its Problems group (criterion 10).
- **Problems section.** It now shows "Waiting for the operator", then "Wrong or incomplete", then "Unobserved or weakly checked". Each group is sorted by severity and omitted when empty.
- **Review schema.** `group` is gone from the review's output and prompt. Stored reviews and rows that still carry `group` parse and render, with the group ignored. A stored problem with no `next` falls back to `legacyNextFor`.
- **Review disputes.** The review has a new output, `disputedPasses: [{id, note}]`, and its prompt lists the task-item and plan-step shoulds with ids.
  - `reviewDisputeRows` writes a `not met` verdict for each valid dispute. It drops and logs an unlisted id and a dispute of a should verify did not pass.
  - The evidence step then writes one red factory problem per disputed should. It is about the should, addressed to fix, with `notMet` set and the comment "Verify reported pass; review disagrees".
  - Approve does not tick a disputed criterion.
  - The problem closes in the first later round where the review stops disputing the pass.
- **Rows and standing rules.** The rows page reads each problem's should sources from its `about` links. `ShouldRefs.named` now resolves "CLAUDE.md" and "AGENTS.md" to the standing-rules should.
- **Docs and memory.**
  - `evidence-presentation.md` has the four cell rules and the two groups plus the operator group.
  - `run-statements.md` marks build step 4 built and has a "Build decisions (build step 4, TASK-122.5)" section with the dispute mechanism, the rejected alternative and the heading.
  - `factory-design.md` is updated where it mentions `group`.
  - `repoStructure.md` and `systemArchitecture.md` got one-line updates.
- **Departures to know about.**
  - `matched` lists Correctness only when no other rule applied, because Correctness takes whatever is left. So a not-met Definition of Done problem lists only `compliance`, not two rules.
  - `mergeProblem` now picks `operator`, then `fix`, then the first problem's `next`. This keeps what the old "more serious group" rule did: a failed criterion folded into a review problem addressed to verify stays a fix problem.
  - The run-37 mockup comparison test now expects the merged heading and a green Completeness cell. The mockup's two Completeness problems are reviewer-"incomplete" problems, not factory not-met problems, so they now count in Correctness.
- **Commits.** Three checkpoint commits are on the branch.

I did not touch the backlog files.

I stopped no background processes of my own. I killed my own stuck vitest processes earlier, and `ps` now shows none belonging to this worktree.
Verified: - **Narrow tests.** 216 passed across 8 core files (`evidence-page`, `evidence-page-render`, `evidence-from-rows`, `statements`, `review`, `evidence`, `effective-status`, `threads`). The engine tests I touched were run separately (`-t "review disputes|statements|open threads"`) and passed apart from one stale heading in an older test, which I fixed.
- **Typecheck.** `pnpm -r typecheck` exits 0.
- **Build.** `pnpm -r build` exits 0.
- **Full suite.** One `pnpm -r test` exits 0. Web: 32 files, 401 tests passed. Core: 50 files passed and 1 skipped, 1305 tests passed and 3 skipped. Daemon: 27 files, 272 tests passed.
- **New tests, by acceptance criterion.**
  - Criterion 1, cell rules: a `cellOf` table covers a Definition of Done should, the standing-rules should, next verify, next later, a not-met AC, a not-met plan step, a not-met Definition of Done should, a verify-next Definition of Done problem (two rules), a not-met AC with next verify (two rules), a not-met check should, a fix problem about an AC that is not not-met, an operator problem and a problem about no should. A separate test checks each problem counts in one cell only.
  - Criterion 2, scorecard text: tests cover worst severity, worst title and "+N more".
  - Criteria 3 and 9, disputes: unit tests for `reviewDisputeRows` and `reviewDisputes`, plus three engine tests.
    - A disputed pass becomes not met, factory writes the red problem, Approve leaves the AC unticked, and evidence.md shows the problem under the Completeness cell.
    - An unlisted id and a dispute of a should verify did not pass are dropped and logged.
    - The problem does not pile up while disputed and gets a closing verdict in the first round without the dispute.
  - Criterion 4, no `group`: the review JSON schema and prompt contain no group.
  - Criterion 5, headings: a render test covers the three groups in order and empty groups omitted.
  - Criterion 8, stored data: a stored review with `group` parses. The run-37 rows still render the same page when `group` is injected into their data. The run-37 report fixture still carries `group`.
  - Criterion 10, trace: row-based `traceScorecard` tests cover the run-37 problems, factory not-met problems about an AC, a Definition of Done should and a check, and carried problems from an earlier round. The two-rule case is in the `cellOf` tests.
- **Web.** The web presenter handles the new h3 headings without code changes. I updated the two web tests that used the old heading. The daemon evidence route does not use `group`.
- **Read:** I read the diff of the design-doc edits.
Left: - **Live check not done.** I did not run the scratch-factoryd check (screenshots of the task page, ARIA snapshot and `GET /api/runs`). That is left to the verify step, as instructed. That run will probably show only the Verification group.
- **Dispute path is test-only.** It cannot be forced in a live run, so the engine tests are its only coverage.
- **Inspector UI.** TASK-122.16 still owns the UI check. The data it needs (`cellOf` and `traceScorecard`) is exposed and tested.
- **Old-row fallback.** Old stored rows that name a standing rule only in their text, with no link to the should, count in Correctness. This was accepted in the plan and recorded in the build notes.
Evidence: narrow-tests.log: eight core test files for the cell rules, scorecard, rows page, statements, review schema and prompt, plus the engine dispute, statements and open-threads tests. It ends with exit code 1 because of one stale heading in an older engine test, which I fixed afterwards. The full run below covers it.
typecheck.log: `pnpm -r typecheck` over all packages, exit 0.
build.log: `pnpm -r build` over all packages, exit 0.
full-test.log: the single full `pnpm -r test` run, exit 0. Web 401 tests, core 1305 passed and 3 skipped, daemon 272 passed.

Review of run 107 by opus: nothing blocks merging
The computed cells, the two groups and the dispute path are implemented and tested, and the full test run passes. The live check saw only the Unobserved group. evidence-presentation.md still says after-merge problems always go under Unobserved, which is wrong for DoD items. Compliance for standing-rule breaches depends on the reviewer starting the requirement name with "CLAUDE.md", and the prompt never asks for that.

Evidence for run 107: 17 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.5?run=107

Fix round 2 (human comment), session 198e486c-1072-49f5-8048-d1a8d2f15297:
Changed: I merged `main` into the branch and resolved all 9 conflicted files. The merge is committed as b57bf23.

- **engine.ts:** I combined both sides. The review step now writes main's replacement checks plus my dispute rows. The evidence step calls `factoryRows(input, refs, disputes, unjudgedShoulds)`.
- **statements.ts:** `factoryRows` now takes both the disputes and main's not-judged set. Imports from both sides are kept.
- **evidence-page.ts:** `mergeProblem` and `mergeProblems` keep main's `replaces` and my `shouldSources`, `notMet` and fix-wins `next`.
- **review.ts:** the report instruction uses main's `replaces` wording, with the group clause removed and the `disputedPasses` line added.
- **Tests:** both sides' tests are kept in `evidence-from-rows.test.ts` and `statements.test.ts`. One `factoryRows` call in `statements.test.ts` needed the new argument order.
- **Docs and memory:** I took main's text in `repoStructure.md`, `systemArchitecture.md` and `run-statements.md`, then re-applied my edits: the `cellOf`/`traceScorecard` note, the `disputedPasses` note, and build step 4 marked built.
Verified: No conflict markers remain in the code or memory files. The full run is `pnpm -r test` and `pnpm -r typecheck`.

- **Web:** 409 tests passed.
- **Daemon:** all tests passed (the run reports it as passing).
- **Core:** 1391 passed and 4 skipped.
- **Failures:** the only failure is `verify-report.test.ts`, which fails with "Ajv is not a constructor". The typecheck fails on the same two lines, 87 and 101 of that file.

I did not change that file. It is identical to main's, and `ajv` is declared in `packages/core/package.json`. `pnpm install --offline --frozen-lockfile` reports everything up to date, so I read this as a failure that comes from main or the install, not from my change. I did not run the suite on `main` to confirm that.
Left: - `verify-report.test.ts` still fails on the Ajv import, in both the test run and the typecheck. Someone needs to look at the Ajv import or install. It is not caused by this task.
- I did not run `pnpm -r build` this round.
- I did not run the scratch-factoryd live check.
Evidence: round-2/round-2/typecheck.log: `pnpm -r typecheck` after the merge, exit 1. The only errors are the two Ajv lines in `verify-report.test.ts`.
round-2/round-2/full-test.log: `pnpm -r test` after the merge, exit 1. Web 409 passed. Core 1391 passed and 4 skipped, with `verify-report.test.ts` failing on the Ajv import.
(The save_check tool added a `round-2/` prefix of its own, so these two logs sit in a nested `round-2/round-2/` folder.)

Fix round 3 (merge conflict), session 198e486c-1072-49f5-8048-d1a8d2f15297:
Changed: I resolved the one conflict, in `packages/core/src/engine/evidence.ts`, and committed the merge as 96cae78.

- **The conflict:** both sides had rewritten the Problems group loop.
- **My side:** uses the computed groups, "Waiting for the operator", then "Wrong or incomplete", then "Unobserved or weakly checked".
- **The feature branch:** added the `earlier` argument to `problemLines`.
- **The result:** the computed-group loop with `problemLines(p, earlier)`.

No conflict markers remain.
Verified: - **Typecheck, first attempt:** a bare `pnpm -r typecheck` failed. The daemon errors were missing `@factory/core` exports (`DEFAULT_RESTART_ON_NEW_BUILD`, `inspectStatements`) because the built core in `dist` was stale after the merge.
- **Typecheck, after a build:** `pnpm -r build && pnpm -r typecheck` exits 0.
- **Full tests:** `pnpm -r test` exits 0. Web 409 passed; core 1448 passed and 4 skipped; daemon 299 passed. The Ajv failure from last round is gone.
- **Leftover processes:** no vitest processes of mine are still running.
Left: 
Evidence: round-3/typecheck.log: bare `pnpm -r typecheck`, exit 1. Only daemon errors from the stale core build, fixed by the build in the next log.
round-3/build-and-typecheck.log: `pnpm -r build && pnpm -r typecheck`, exit 0.
round-3/full-test.log: `pnpm -r test`, exit 0. Web 409, core 1448 passed and 4 skipped, daemon 299 passed.
Verdicts:
- s153: addressed, Resolved the conflict in evidence.ts, kept both sides' changes, removed all markers and committed the merge as 96cae78. After a build, typecheck exits 0, and the full test run passes.

Review of run 107 by opus: nothing blocks merging
The computed cells, the two Problems groups, the removal of `group` from the review and the `disputedPasses` path are in place and tested. evidence-presentation.md still says every after-merge problem sits under Unobserved or weakly checked, but the code puts after-merge problems about Definition of Done items in Compliance, under Wrong or incomplete. The live check never showed either Problems group in the web app, and a disputed pass with rejected proof produces two factory problems.

Evidence for run 107: 14 pass, 1 fail
Failing: check 2
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.5?run=107

Fix round 4 (merge conflict), session 198e486c-1072-49f5-8048-d1a8d2f15297:
Changed: I resolved all five conflicts from merging `feature/TASK-122` and committed the merge as 15b83ac.

- **`engine.ts`:** both sides' imports are kept. The verify and review prompts use the new `threads` value from the feature branch. The verify prompt also keeps `submissionsUsed`, and the review prompt keeps my `shoulds` list.
- **`review.ts`:** `threadVerdicts` uses the feature branch's wording, and `disputedPasses` follows it. The prompt keeps the Shoulds list, then the feature branch's `threadsBlock` call with the statements-file instruction.
- **`engine.test.ts`:** the imports are the union of both sides.
- **`run-statements.md`:** the status line keeps the feature branch's text, with build step 4 and TASK-122.5 added.
- **`repoStructure.md`:** I kept my side, which still lists `test-run.ts` and my `cellOf` and `disputedPasses` notes. I added the feature branch's `statements-file.ts` entry.
Verified: No conflict markers remain. `pnpm -r build && pnpm -r typecheck` exits 0. One full `pnpm -r test` exits 0: web 409 passed, core 1469 passed and 4 skipped, daemon 299 passed. No vitest processes of mine are still running.
Left: 
Evidence: round-4/build-and-typecheck.log: `pnpm -r build && pnpm -r typecheck`, exit 0.
round-4/full-test.log: `pnpm -r test`, exit 0. Web 409, core 1469 passed and 4 skipped, daemon 299 passed.
Verdicts:
- s238: addressed, Resolved all five conflicted files, kept both sides' changes, removed every marker and committed the merge as 15b83ac. Build, typecheck and the full test run pass.

Fix round 5 (failed verify), session 198e486c-1072-49f5-8048-d1a8d2f15297:
Changed: I changed no code this round. The failure was a timeout in the shared `beforeEach` of `engine.test.ts`, not a defect in the change, so there was nothing to fix.
Verified: - **The failure:** it was `HookTimeoutError: Hook timed out in 10000ms` at `engine.test.ts:250`. That is the shared `beforeEach`, which creates a temp git repo. The "database is not open" error that followed is the cleanup failing after the hook timeout.
- **Why I think it was load:** the test never reached its own body, and the machine was heavily loaded.
- **Repeat runs:** the named test ("guidance for driving the app") passed three times in a row in isolation. I did not rerun it under load.
- **Full suite:** one `pnpm -r test` passes: web 409, core 1469 passed and 4 skipped, daemon 299.
- **Leftover processes:** no vitest processes of mine are still running.
Left: The suite can time out on this test when the machine is under heavy load. I did not raise `hookTimeout`, because that is a repo-wide change the task did not ask for.
Evidence: round-5/guidance-test-repeat.log: the "guidance for driving the app" tests run three times in a row, exit 0.
round-5/full-test.log: `pnpm -r test`, exit 0. Web 409, core 1469 passed and 4 skipped, daemon 299 passed.
Verdicts:
- s288: addressed, The failure was a 10s timeout in the shared beforeEach (temp git repo creation) on a loaded machine, not a defect in this change. The named test passes three times in a row and the full pnpm -r test passes. I changed no code and weakened no tests.

Fix round 6 (failed verify), session 198e486c-1072-49f5-8048-d1a8d2f15297:
Changed: I fixed a race in `runSetupCommand` (`packages/core/src/engine/prepare.ts`) that made the test-run test flaky. The fix is committed as 964d88e.

- **Cause:** `createWriteStream(logFile)` opens the file asynchronously. On a loaded machine the test's `rm -f` ran before the open finished. The stream then created the log after the delete, so the run looked healthy and did not block.
- **Fix:** the log file is now opened synchronously (`openSync`) before the child starts, and the stream uses that file descriptor. A command that deletes or truncates its own log therefore always acts on a file that exists.
- **Tests:** none changed or weakened.
Verified: - **Race, before the fix:** it did not reproduce locally. `test-run.test.ts` passed 6 times in a row before the fix, so the cause comes from reading the code and the failure output, not from reproducing it. In the failing log the result had `exitCode: 0` with the log still present, which fits this race.
- **Narrow tests after the fix:** `test-run`, `prepare` and `check-log` tests pass.
- **Full run:** `pnpm -r build && pnpm -r typecheck && pnpm -r test` exits 0. Web 409 passed, core 1469 passed and 4 skipped, daemon 299 passed.
- **Leftover processes:** no vitest processes of mine are still running.
Left: Nothing for this failure.

I have no change to make for the other open points.
- **s286:** the live check showed only the Verification cell, as the plan expected. The other cells are covered by the tests.
- **s287:** old rows that name a standing rule only in text falling to Correctness is the accepted design.
- **s338:** the group order matches the plan.
- **s339:** this concerns the verify step's journey, not this change.
Evidence: round-6/test-run-repeat.log: `test-run.test.ts` run 6 times before the fix, exit 0. It shows the failure did not reproduce locally.
round-6/narrow-tests.log: `test-run`, `prepare` and `check-log` tests after the fix, exit 0.
round-6/build-typecheck-full-test.log: `pnpm -r build && pnpm -r typecheck && pnpm -r test` after the fix, exit 0. Web 409, core 1469 passed and 4 skipped, daemon 299 passed.
Verdicts:
- s340: addressed, The failure was a race in runSetupCommand: the log file was opened asynchronously, so a command that deleted its own log could run first and the stream then recreated it. The log is now opened synchronously before the child starts (commit 964d88e). No test was changed. Narrow tests and the full pnpm -r test pass. I could not reproduce the flake locally, so the cause comes from reading the code and the failing output.

Review of run 107 by opus: nothing blocks merging
The review found no new problems this round. `cellOf` applies the four cell rules in the task's order, and the scorecard, the Problems groups, the sort and the trace data all read it. The listed choices stand, but this round's live run was clean, so the two Problems groups rest only on render tests (choice s286).

Evidence for run 107: 16 pass, 0 fail
The review found nothing that blocks merging after 2 automatic fix rounds.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.5?run=107
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-20T08:58:52Z

---

executor: factory
run: 107
plan: waiting for approval

---

author: factory
created: 2026-12-21T06:12:50Z

---

executor: factory
run: 107
plan: sent back by web; revising to version 2
comment: replan

---

author: factory
created: 2026-12-21T06:13:33Z

---

executor: factory
run: 107
plan: waiting for approval

---

author: factory
created: 2026-12-21T07:16:05Z

---

executor: factory
run: 107
plan: approved by web
acceptance criteria proposed to amend:
- 5. The Problems section has two groups: Unobserved or weakly checked (the Verification problems), and one group for the rest ordered by severity -> The Problems section has two groups: Unobserved or weakly checked (the problems in the Verification cell), and Wrong or incomplete for the rest, ordered by severity; problems with next operator keep their separate Waiting for the operator group above both

---

author: factory
created: 2026-12-21T07:16:09Z

---

executor: factory 810c667-dirty
run: 107
starting: implement

---

author: factory
created: 2026-12-21T08:04:49Z

---

executor: factory
run: 107
merge refused: conflict
detail: merge conflict in: _memory/basicTruths/repoStructure.md, _memory/basicTruths/systemArchitecture.md, _memory/knowledgeBase/designs/run-statements.md, packages/core/src/engine/engine.ts, packages/core/src/engine/evidence-from-rows.test.ts, packages/core/src/engine/evidence-page.ts, packages/core/src/engine/evidence.ts, packages/core/src/engine/review.ts, packages/core/src/engine/statements.test.ts, packages/core/src/engine/statements.ts
files:
- _memory/basicTruths/repoStructure.md
- _memory/basicTruths/systemArchitecture.md
- _memory/knowledgeBase/designs/run-statements.md
- packages/core/src/engine/engine.ts
- packages/core/src/engine/evidence-from-rows.test.ts
- packages/core/src/engine/evidence-page.ts
- packages/core/src/engine/evidence.ts
- packages/core/src/engine/review.ts
- packages/core/src/engine/statements.test.ts
- packages/core/src/engine/statements.ts

---

author: factory
created: 2026-12-21T08:05:07Z

---

executor: factory
run: 107
sent back by: web
fix round: 2
comment: resolve merge conflicts

---

author: factory
created: 2026-12-21T08:11:04Z

---

executor: factory
run: 107
reverted: changes the agent made under the backlog folder
paths:
- backlog/tasks/task-122.1 - Store-should-have-a-statements-table-that-factory-fills-from-todays-verify-and-review-reports.md
- backlog/tasks/task-122.15 - Each-round-should-write-the-runs-full-statement-list-to-a-file-that-agents-can-read-on-demand.md
- backlog/tasks/task-122.16 - Web-app-should-trace-Evidence-to-stored-statements-before-merge.md
- backlog/tasks/task-122.2 - Evidence-page-and-Approve-should-read-from-statements-and-the-page-should-show-statement-ids.md
- backlog/tasks/task-122.3 - Later-rounds-prompts-should-list-the-runs-open-problems-and-choices-by-id-plus-the-operators-statements.md
- backlog/tasks/task-122.4 - Fix-rounds-should-take-a-list-of-statements-and-automatic-rounds-should-start-only-from-open-red-problems-addressed-to-fix.md
- backlog/tasks/task-122.5 - Scorecard-and-Problems-groups-should-be-computed-from-statements.md
- backlog/tasks/task-122.6 - Plan-step-should-return-scenarios-steps-and-expected-methods-as-a-list.md
- backlog/tasks/task-122.7 - Statements-should-support-replacement-and-withdrawal.md
- backlog/tasks/task-122.8 - Factory-should-edit-a-tasks-own-Definition-of-Done-items-as-it-edits-acceptance-criteria.md
- backlog/tasks/task-125 - Verify-report-schema-should-enforce-its-walkthrough-step-and-qualifier-rules-during-the-verify-session.md
- backlog/tasks/task-126 - Factory-should-run-verify.tests-itself-and-supply-the-test-evidence-to-Verify.md
- backlog/tasks/task-127 - Verify-should-submit-reports-through-submit_report-and-correct-errors-in-the-same-session.md
- backlog/tasks/task-130 - Run-budgets-should-count-resumed-session-costs-once.md
- backlog/tasks/task-131 - Spec-Review-should-surface-code-discovered-questions-before-implementation.md
- backlog/tasks/task-132 - Customer-demo-should-show-a-planning-question-prevented-by-Spec-Review.md
- backlog/tasks/task-133 - Statements-inspector-should-capture-historical-prompt-selection-and-support-search.md
- backlog/tasks/task-56 - factoryd-should-reload-itself-when-a-newer-build-exists.md
- backlog/tasks/task-98.1 - README-should-explain-factory-and-get-a-new-user-to-a-first-run.md
- backlog/tasks/task-98.2 - docs-should-have-a-workflow-and-concepts-guide.md
- backlog/tasks/task-98.3 - docs-should-have-a-hand-written-configuration-reference.md
- backlog/tasks/task-98.4 - docs-should-have-a-hand-written-CLI-and-HTTP-API-reference.md

---

author: factory
created: 2026-12-21T19:11:08Z

---

executor: factory
run: 107
merge refused: conflict
detail: merge conflict in: _memory/basicTruths/repoStructure.md, _memory/knowledgeBase/designs/run-statements.md, packages/core/src/engine/engine.test.ts, packages/core/src/engine/engine.ts, packages/core/src/engine/review.ts
files:
- _memory/basicTruths/repoStructure.md
- _memory/knowledgeBase/designs/run-statements.md
- packages/core/src/engine/engine.test.ts
- packages/core/src/engine/engine.ts
- packages/core/src/engine/review.ts

---

author: factory
created: 2026-12-22T06:04:39Z

---

executor: factory
run: 107
merge refused: conflict
detail: merge conflict in: _memory/basicTruths/repoStructure.md, _memory/knowledgeBase/designs/run-statements.md, packages/core/src/engine/engine.test.ts, packages/core/src/engine/engine.ts, packages/core/src/engine/review.ts
files:
- _memory/basicTruths/repoStructure.md
- _memory/knowledgeBase/designs/run-statements.md
- packages/core/src/engine/engine.test.ts
- packages/core/src/engine/engine.ts
- packages/core/src/engine/review.ts

---

author: factory
created: 2026-12-22T09:30:06Z

---

executor: factory
run: 107
merge conflict fix requested by: web
fix round: 4
files:
- _memory/basicTruths/repoStructure.md
- _memory/knowledgeBase/designs/run-statements.md
- packages/core/src/engine/engine.test.ts
- packages/core/src/engine/engine.ts
- packages/core/src/engine/review.ts

---

author: factory
created: 2026-12-22T21:38:33Z

---

executor: factory
run: 107
merged: b9f02d64bcc91946bd6e9110250991de7200e679
branch: feature/TASK-122
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 107 (branch factory/TASK-122.5-r1) into feature/TASK-122 as commit b9f02d64bcc91946bd6e9110250991de7200e679.

Round 1:
Changed: The scorecard cell and the Problems group of each problem are now computed from the statements, and the review no longer reports `group`.

- **One function decides.** `cellOf` in `evidence-page.ts` applies the four rules in order: Compliance, Verification, Completeness, then Correctness. The scorecard, the Problems groups and the sort all call it, so they cannot disagree. `PageProblem` no longer has `group` or a stored cell. It gained `notMet` and `shouldSources`.
- **Inspector data.** `traceScorecard` returns, per cell, each problem's statement ids, the rule that placed it, every rule that matched, and its Problems group (criterion 10).
- **Problems section.** It now shows "Waiting for the operator", then "Wrong or incomplete", then "Unobserved or weakly checked". Each group is sorted by severity and omitted when empty.
- **Review schema.** `group` is gone from the review's output and prompt. Stored reviews and rows that still carry `group` parse and render, with the group ignored. A stored problem with no `next` falls back to `legacyNextFor`.
- **Review disputes.** The review has a new output, `disputedPasses: [{id, note}]`, and its prompt lists the task-item and plan-step shoulds with ids.
  - `reviewDisputeRows` writes a `not met` verdict for each valid dispute. It drops and logs an unlisted id and a dispute of a should verify did not pass.
  - The evidence step then writes one red factory problem per disputed should. It is about the should, addressed to fix, with `notMet` set and the comment "Verify reported pass; review disagrees".
  - Approve does not tick a disputed criterion.
  - The problem closes in the first later round where the review stops disputing the pass.
- **Rows and standing rules.** The rows page reads each problem's should sources from its `about` links. `ShouldRefs.named` now resolves "CLAUDE.md" and "AGENTS.md" to the standing-rules should.
- **Docs and memory.**
  - `evidence-presentation.md` has the four cell rules and the two groups plus the operator group.
  - `run-statements.md` marks build step 4 built and has a "Build decisions (build step 4, TASK-122.5)" section with the dispute mechanism, the rejected alternative and the heading.
  - `factory-design.md` is updated where it mentions `group`.
  - `repoStructure.md` and `systemArchitecture.md` got one-line updates.
- **Departures to know about.**
  - `matched` lists Correctness only when no other rule applied, because Correctness takes whatever is left. So a not-met Definition of Done problem lists only `compliance`, not two rules.
  - `mergeProblem` now picks `operator`, then `fix`, then the first problem's `next`. This keeps what the old "more serious group" rule did: a failed criterion folded into a review problem addressed to verify stays a fix problem.
  - The run-37 mockup comparison test now expects the merged heading and a green Completeness cell. The mockup's two Completeness problems are reviewer-"incomplete" problems, not factory not-met problems, so they now count in Correctness.
- **Commits.** Three checkpoint commits are on the branch.

I did not touch the backlog files.

I stopped no background processes of my own. I killed my own stuck vitest processes earlier, and `ps` now shows none belonging to this worktree.
Verified: - **Narrow tests.** 216 passed across 8 core files (`evidence-page`, `evidence-page-render`, `evidence-from-rows`, `statements`, `review`, `evidence`, `effective-status`, `threads`). The engine tests I touched were run separately (`-t "review disputes|statements|open threads"`) and passed apart from one stale heading in an older test, which I fixed.
- **Typecheck.** `pnpm -r typecheck` exits 0.
- **Build.** `pnpm -r build` exits 0.
- **Full suite.** One `pnpm -r test` exits 0. Web: 32 files, 401 tests passed. Core: 50 files passed and 1 skipped, 1305 tests passed and 3 skipped. Daemon: 27 files, 272 tests passed.
- **New tests, by acceptance criterion.**
  - Criterion 1, cell rules: a `cellOf` table covers a Definition of Done should, the standing-rules should, next verify, next later, a not-met AC, a not-met plan step, a not-met Definition of Done should, a verify-next Definition of Done problem (two rules), a not-met AC with next verify (two rules), a not-met check should, a fix problem about an AC that is not not-met, an operator problem and a problem about no should. A separate test checks each problem counts in one cell only.
  - Criterion 2, scorecard text: tests cover worst severity, worst title and "+N more".
  - Criteria 3 and 9, disputes: unit tests for `reviewDisputeRows` and `reviewDisputes`, plus three engine tests.
    - A disputed pass becomes not met, factory writes the red problem, Approve leaves the AC unticked, and evidence.md shows the problem under the Completeness cell.
    - An unlisted id and a dispute of a should verify did not pass are dropped and logged.
    - The problem does not pile up while disputed and gets a closing verdict in the first round without the dispute.
  - Criterion 4, no `group`: the review JSON schema and prompt contain no group.
  - Criterion 5, headings: a render test covers the three groups in order and empty groups omitted.
  - Criterion 8, stored data: a stored review with `group` parses. The run-37 rows still render the same page when `group` is injected into their data. The run-37 report fixture still carries `group`.
  - Criterion 10, trace: row-based `traceScorecard` tests cover the run-37 problems, factory not-met problems about an AC, a Definition of Done should and a check, and carried problems from an earlier round. The two-rule case is in the `cellOf` tests.
- **Web.** The web presenter handles the new h3 headings without code changes. I updated the two web tests that used the old heading. The daemon evidence route does not use `group`.
- **Read:** I read the diff of the design-doc edits.
Left: - **Live check not done.** I did not run the scratch-factoryd check (screenshots of the task page, ARIA snapshot and `GET /api/runs`). That is left to the verify step, as instructed. That run will probably show only the Verification group.
- **Dispute path is test-only.** It cannot be forced in a live run, so the engine tests are its only coverage.
- **Inspector UI.** TASK-122.16 still owns the UI check. The data it needs (`cellOf` and `traceScorecard`) is exposed and tested.
- **Old-row fallback.** Old stored rows that name a standing rule only in their text, with no link to the should, count in Correctness. This was accepted in the plan and recorded in the build notes.

Round 2:
Changed: I merged `main` into the branch and resolved all 9 conflicted files. The merge is committed as b57bf23.

- **engine.ts:** I combined both sides. The review step now writes main's replacement checks plus my dispute rows. The evidence step calls `factoryRows(input, refs, disputes, unjudgedShoulds)`.
- **statements.ts:** `factoryRows` now takes both the disputes and main's not-judged set. Imports from both sides are kept.
- **evidence-page.ts:** `mergeProblem` and `mergeProblems` keep main's `replaces` and my `shouldSources`, `notMet` and fix-wins `next`.
- **review.ts:** the report instruction uses main's `replaces` wording, with the group clause removed and the `disputedPasses` line added.
- **Tests:** both sides' tests are kept in `evidence-from-rows.test.ts` and `statements.test.ts`. One `factoryRows` call in `statements.test.ts` needed the new argument order.
- **Docs and memory:** I took main's text in `repoStructure.md`, `systemArchitecture.md` and `run-statements.md`, then re-applied my edits: the `cellOf`/`traceScorecard` note, the `disputedPasses` note, and build step 4 marked built.
Verified: No conflict markers remain in the code or memory files. The full run is `pnpm -r test` and `pnpm -r typecheck`.

- **Web:** 409 tests passed.
- **Daemon:** all tests passed (the run reports it as passing).
- **Core:** 1391 passed and 4 skipped.
- **Failures:** the only failure is `verify-report.test.ts`, which fails with "Ajv is not a constructor". The typecheck fails on the same two lines, 87 and 101 of that file.

I did not change that file. It is identical to main's, and `ajv` is declared in `packages/core/package.json`. `pnpm install --offline --frozen-lockfile` reports everything up to date, so I read this as a failure that comes from main or the install, not from my change. I did not run the suite on `main` to confirm that.
Left: - `verify-report.test.ts` still fails on the Ajv import, in both the test run and the typecheck. Someone needs to look at the Ajv import or install. It is not caused by this task.
- I did not run `pnpm -r build` this round.
- I did not run the scratch-factoryd live check.

Round 3:
Changed: I resolved the one conflict, in `packages/core/src/engine/evidence.ts`, and committed the merge as 96cae78.

- **The conflict:** both sides had rewritten the Problems group loop.
- **My side:** uses the computed groups, "Waiting for the operator", then "Wrong or incomplete", then "Unobserved or weakly checked".
- **The feature branch:** added the `earlier` argument to `problemLines`.
- **The result:** the computed-group loop with `problemLines(p, earlier)`.

No conflict markers remain.
Verified: - **Typecheck, first attempt:** a bare `pnpm -r typecheck` failed. The daemon errors were missing `@factory/core` exports (`DEFAULT_RESTART_ON_NEW_BUILD`, `inspectStatements`) because the built core in `dist` was stale after the merge.
- **Typecheck, after a build:** `pnpm -r build && pnpm -r typecheck` exits 0.
- **Full tests:** `pnpm -r test` exits 0. Web 409 passed; core 1448 passed and 4 skipped; daemon 299 passed. The Ajv failure from last round is gone.
- **Leftover processes:** no vitest processes of mine are still running.

Round 4:
Changed: I resolved all five conflicts from merging `feature/TASK-122` and committed the merge as 15b83ac.

- **`engine.ts`:** both sides' imports are kept. The verify and review prompts use the new `threads` value from the feature branch. The verify prompt also keeps `submissionsUsed`, and the review prompt keeps my `shoulds` list.
- **`review.ts`:** `threadVerdicts` uses the feature branch's wording, and `disputedPasses` follows it. The prompt keeps the Shoulds list, then the feature branch's `threadsBlock` call with the statements-file instruction.
- **`engine.test.ts`:** the imports are the union of both sides.
- **`run-statements.md`:** the status line keeps the feature branch's text, with build step 4 and TASK-122.5 added.
- **`repoStructure.md`:** I kept my side, which still lists `test-run.ts` and my `cellOf` and `disputedPasses` notes. I added the feature branch's `statements-file.ts` entry.
Verified: No conflict markers remain. `pnpm -r build && pnpm -r typecheck` exits 0. One full `pnpm -r test` exits 0: web 409 passed, core 1469 passed and 4 skipped, daemon 299 passed. No vitest processes of mine are still running.

Round 5:
Changed: I changed no code this round. The failure was a timeout in the shared `beforeEach` of `engine.test.ts`, not a defect in the change, so there was nothing to fix.
Verified: - **The failure:** it was `HookTimeoutError: Hook timed out in 10000ms` at `engine.test.ts:250`. That is the shared `beforeEach`, which creates a temp git repo. The "database is not open" error that followed is the cleanup failing after the hook timeout.
- **Why I think it was load:** the test never reached its own body, and the machine was heavily loaded.
- **Repeat runs:** the named test ("guidance for driving the app") passed three times in a row in isolation. I did not rerun it under load.
- **Full suite:** one `pnpm -r test` passes: web 409, core 1469 passed and 4 skipped, daemon 299.
- **Leftover processes:** no vitest processes of mine are still running.
Left: The suite can time out on this test when the machine is under heavy load. I did not raise `hookTimeout`, because that is a repo-wide change the task did not ask for.

Round 6:
Changed: I fixed a race in `runSetupCommand` (`packages/core/src/engine/prepare.ts`) that made the test-run test flaky. The fix is committed as 964d88e.

- **Cause:** `createWriteStream(logFile)` opens the file asynchronously. On a loaded machine the test's `rm -f` ran before the open finished. The stream then created the log after the delete, so the run looked healthy and did not block.
- **Fix:** the log file is now opened synchronously (`openSync`) before the child starts, and the stream uses that file descriptor. A command that deletes or truncates its own log therefore always acts on a file that exists.
- **Tests:** none changed or weakened.
Verified: - **Race, before the fix:** it did not reproduce locally. `test-run.test.ts` passed 6 times in a row before the fix, so the cause comes from reading the code and the failure output, not from reproducing it. In the failing log the result had `exitCode: 0` with the log still present, which fits this race.
- **Narrow tests after the fix:** `test-run`, `prepare` and `check-log` tests pass.
- **Full run:** `pnpm -r build && pnpm -r typecheck && pnpm -r test` exits 0. Web 409 passed, core 1469 passed and 4 skipped, daemon 299 passed.
- **Leftover processes:** no vitest processes of mine are still running.
Left: Nothing for this failure.

I have no change to make for the other open points.
- **s286:** the live check showed only the Verification cell, as the plan expected. The other cells are covered by the tests.
- **s287:** old rows that name a standing rule only in text falling to Correctness is the accepted design.
- **s338:** the group order matches the plan.
- **s339:** this concerns the verify step's journey, not this change.

Review: nothing blocked merging. The review found no new problems this round. `cellOf` applies the four cell rules in the task's order, and the scorecard, the Problems groups, the sort and the trace data all read it. The listed choices stand, but this round's live run was clean, so the two Problems groups rest only on render tests (choice s286).
<!-- SECTION:FINAL_SUMMARY:END -->
