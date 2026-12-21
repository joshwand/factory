---
id: TASK-122.5
title: Scorecard and Problems groups should be computed from statements
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-14T01:14:35Z'
updated_date: '2026-12-21T07:16:08Z'
labels:
  - engine
  - evidence
  - web
  - factory:claimed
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
- [ ] #1 Each open problem shows in exactly one scorecard cell, the first that matches in this order: Compliance (about a Definition of Done should or the standing-rules should), Verification (`next` verify or later), Completeness (factory's not-met problem for a should from an acceptance criterion or the plan), Correctness (every other open problem)
- [ ] #2 A cell shows the worst severity among its problems and the title of the worst one, with the count of others at that severity
- [ ] #3 When the review disagrees with verify's pass on a should, the should is not met and factory's problem for it shows in Completeness
- [ ] #4 The review no longer reports `group`, and its prompt no longer asks for it
- [ ] #5 The Problems section has two groups: Unobserved or weakly checked (the problems in the Verification cell), and Wrong or incomplete for the rest, ordered by severity; problems with next operator keep their separate Waiting for the operator group above both
- [ ] #6 The web app's task page shows the two groups and the scorecard for such a run, checked in a scratch factoryd
- [ ] #7 evidence-presentation.md describes the two groups and the cell rules
- [ ] #8 Reports stored with a `group` still render
- [ ] #9 Tests cover each cell rule, a problem that matches two rules, and problems addressed to the operator or about no should
- [ ] #10 Statements inspector (TASK-122.16) — Trace a scorecard cell or Problems group to the contributing statement IDs and the rules used by Evidence. Verify why a problem matching two rules is counted or excluded in each place. If the inspector is pending, expose and test the underlying data here. TASK-122.16 then owns the UI check.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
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
<!-- COMMENTS:END -->
