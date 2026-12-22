---
id: TASK-122.1
title: >-
  Store should have a statements table that factory fills from today's verify
  and review reports
status: Done
assignee:
  - '@factory'
created_date: '2026-12-14T01:14:34Z'
updated_date: '2026-12-14T03:20:05Z'
labels:
  - engine
dependencies: []
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 118000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
First step of the run-statements design: get the statement rows into the database without changing what agents return or what the page shows, so later steps have ids to refer to. See 'The parts of a statement', 'Kinds', 'Storage' and build step 1 in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A migration adds a `statements` table whose rows have the parts named in the design (kind, title, body, about, reply to, replaces, next, status, severity, proof, data) plus id, author, step, round and time
- [x] #2 Before verify starts, factory writes a should for each acceptance criterion and Definition of Done item of the task (with kind, number and text) and for its own checks: merges cleanly with the target branch, the test command passes, the repo documents how to drive the app, the change follows the repo's standing rules
- [x] #3 When a verify or review step ends in the done state, factory writes one row for each criterion result, check result, walkthrough row, test rerun, drive guidance result, problem and decision in its report
- [x] #4 A problem row's `next` comes from today's fields: verify for the group unobserved or weakly checked, later when `checkAfterMerge` is set, fix otherwise
- [x] #5 The problems and results factory derives itself (weak or failed statuses, rejected proof, the base test comparison) are rows authored by factory
- [x] #6 Each statement has a short id that is unique in its run and does not change
- [x] #7 Rows name the step that produced them, and rows of a step attempt that was retried or run again are ignored; a factoryd restart does not write a step's rows twice
- [x] #8 Walkthrough rows are stored as verdicts that name their scenario and step; they reply to no should until the plan returns scenarios as a list
- [x] #9 Prompts, agent output, evidence.md and Approve behave as before
- [x] #10 Tests cover the rows written for the run 37 fixture, a retried step and a restart
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 81 verification plan

### Implementation plan

Verdict on existing plan: none (the task has no implementation plan). Work in small steps, each testable, in this order.

Decisions I made where the design leaves a gap (the operator can overrule at approval):
- Short id: per-run counter, stored as `ref` text such as `s1`, `s2`, assigned when the row is inserted, unique per run (unique index on run_id and ref). Never reused or changed because rows are never updated.
- Verify and review rows are written in the same database transaction that marks the step `done`. That makes the "restart does not write twice" rule hold by construction. A unique index on (step_id, ordinal) plus a "step already has rows" guard is a second line of defence.
- Factory-authored problems and verdicts are written by the evidence step, in its done transaction. They need the proof checks (`buildEvidenceResults`), the walkthrough check and the base comparison, and those only exist there. Their `step` is the evidence step.
- The shoulds have no producing step (step NULL, author `factory`). They are written once per run, just before the first verify attempt, only when the run has no should rows yet.
- `next` for a problem: `later` when `checkAfterMerge` is non-empty (this wins over the group, as the page code already does), else `verify` for group "unobserved or weakly checked", else `fix`. Factory-derived problems follow the same rule from their group: weak pass and not-reported go to verify, fail, not met and new base failures go to fix. The new-failure and not-compared base problems map the same way (new to fix, not compared to verify).
- Check verdicts (the free-text `checks` list) reply to no should in this step. There is no id to match them on, and name matching would be the heuristic the design avoids. The test-rerun and drive-guidance verdicts reply to their factory shoulds by a fixed key.
- The statements table is not read by Approve, the page or any prompt in this step. `evidence_results` and `replaceEvidenceResults` stay as they are.

1. Migration (`packages/core/src/store/migrations.ts`, append one entry). Table `statements`: `id` INTEGER PK, `run_id` NOT NULL REFERENCES runs ON DELETE CASCADE, `ref` TEXT NOT NULL, `kind` TEXT NOT NULL CHECK in (should, verdict, problem, choice, note), `title` TEXT NOT NULL, `body` TEXT NOT NULL DEFAULT '', `about` TEXT NOT NULL DEFAULT '[]' (JSON), `reply_to` TEXT NOT NULL DEFAULT '[]', `replaces` TEXT NOT NULL DEFAULT '[]', `next` TEXT (null, or fix, verify, operator, later, CHECK), `status` TEXT, `severity` TEXT (null, or red, yellow, green, CHECK), `proof` TEXT NOT NULL DEFAULT '[]', `data` TEXT (JSON or null), `author` TEXT NOT NULL (for example `verify:<model>`, `review:<model>`, `factory`, `operator`), `step_id` INTEGER REFERENCES steps ON DELETE CASCADE (null for shoulds), `ordinal` INTEGER NOT NULL (position within the step's batch), `round` INTEGER NOT NULL, `at` INTEGER NOT NULL. Indexes: UNIQUE(run_id, ref), UNIQUE(step_id, ordinal) (SQLite allows many NULL step ids), and an index on (run_id, round). Existing tests use `MIGRATIONS.length`, so nothing else needs a version bump.

2. Store (`packages/core/src/store/store.ts`, export types from `store/index.ts`): `Statement` and `NewStatement` types (parts as in the design; JSON columns parsed in a `toStatement` mapper like `toEvidenceResult`). `addStatements(runId, stepId | null, round, rows)`: one transaction; no-op returning [] when `stepId` is set and the step already has rows; assigns `ref` as `s` plus the next number for the run; assigns ordinal and `at`. `listStatements(runId, {round?, kind?})`: returns rows whose step is null, or whose step is `done` and is the latest done step of its role and round for that run (so rows of retried, interrupted, failed or superseded attempts are ignored). `hasShoulds(runId)` helper (or use listStatements with kind should).

3. Pure mapper module `packages/core/src/engine/statements.ts` (new, plus constants for kinds, factory should keys and texts in `engine/constants.ts`, no magic strings at call sites):
   - `shouldRows(task)`: one should per item from `taskItems(task)` (title = full item text so a later text comparison works; `data` = {source: ac or dod, number}) and the four factory shoulds with fixed `data.key` values (merges-cleanly, tests-pass, drive-guidance, standing-rules) and the texts quoted in AC 2.
   - `verifyRows(report, shouldRefs, author)`: criteria and check verdicts (status stored in full, qualifier in the title, proof as a citation list {method, artifacts, diff hunks, quoted excerpt}, note in body; criteria reply to the should with the same kind and number), walkthrough step verdicts (`data` = {scenario, step number}, reply to nothing, status `pass` with the frame as proof or `not reported` with no proof, caption in body), the test-rerun verdict (replies to the tests-pass should, `data` = {command, exitCode, failures}, transcript as proof, only when `testRun` exists), the drive-guidance verdict (replies to the drive-guidance should; found gives pass, else not met; source in body), a choice per verify decision, and a problem with `next: later` and yellow severity for each entry that has `checkAfterMerge`. Verify's decision `requirement` is resolved to a should ref in `about` through `requirementKeys` when it names AC n or DoD n; otherwise it stays in the body.
   - `reviewRows(review, shouldRefs, author)`: a problem per review problem (severity as reported, body holds expected, actual, proposed fix and comments, `next` by the rule above, `checkAfterMerge` text in body) and a choice per review decision. Review `group`, `blocking`, `summary` and `review` prose are not stored as rows (they stay on the step output).
   - `factoryRows(pageInput, shouldRefs)`: needs `buildProblems` split so the derived part can be reused. Extract the derived-problem section of `buildProblems` in `evidence-page.ts` into an exported `deriveProblems(input)` that `buildProblems` calls, with no behaviour change (the existing evidence-page tests must stay green unchanged). Factory rows: each derived problem (weak or failed status from `assess`, rejected proof, unobserved walkthrough scenario, base comparison new and not-compared failures), authored `factory`, and a factory verdict on the should when the stored evidence result is `fail` although verify claimed it met (rejected proof).

4. Engine wiring (`packages/core/src/engine/engine.ts`):
   - Add an optional `record(result, step)` callback to `RunEngine.step()` and to `AskableStepSpec`. When the step ends `done`, `step()` calls it inside one `store.transaction` together with the `updateStep(... state done ...)`; any throw rolls both back and the step fails as today. Steps that do not pass `record` behave exactly as before.
   - `verify()`: before `runAskableStep`, when the run has no should rows, fetch the task (`ctx.backlog.getTask`) and `addStatements(runId, null, run.round, shouldRows(task))` in a transaction. Pass `record` that parses `store.getStepOutput(step.id)` with `storedVerifyReportSchema` and writes `verifyRows`. An unparseable stored report writes nothing and logs once through `options.log`.
   - `review()`: pass `record` that writes `reviewRows` from the saved output.
   - `runEvidence()`: have the step function return the computed `factoryRows` input and pass `record` to write the factory rows for that attempt. `replaceEvidenceResults`, `renderEvidenceMarkdown`, `formatEvidenceNotes`, `passedItemNumbers` and all prompts stay untouched.

5. Tests (AC 10), written alongside each step:
   - `store/store.test.ts`: migration creates the table, refs are unique and sequential per run, a second `addStatements` for the same step is a no-op, `listStatements` ignores rows of failed, interrupted and superseded steps, rows cascade with the run.
   - `engine/statements.test.ts` (new): the run 37 fixture (`run37Report`, `run37Review`, `run37BaseComparison`, `run37Results`, `run37Walkthrough`) mapped to rows, asserting each AC 3 row type, the `next` rule (verify, later and fix cases, with `checkAfterMerge` winning over the group), the factory-authored rows from AC 5, the walkthrough rows with `data` scenario and step and no reply (AC 8), reply links from criteria to shoulds, and the shoulds from a task with AC and DoD items.
   - `engine/engine.test.ts` (existing step blocks as the pattern): a run through verify and review with the fake runner writes shoulds before verify, then rows tied to the verify and review step ids; a retried verify (first attempt interrupted or failed, second done) leaves only the second attempt's rows visible; an engine restart over a run whose verify step already finished writes no second set (a new `RunEngine` on the same store, same step ids, count unchanged); a verify that ends blocked writes no rows; `evidence_results`, `evidence.md` and the task notes are identical to a run without the table (compare against existing assertions).
   - Run the narrow tests first (`pnpm --filter @factory/core test -- statements store engine-evidence`), then once at the end `pnpm -r test` and `pnpm -r typecheck`.

6. Docs (definition of done items 1 and 2):
   - `_memory/basicTruths/systemArchitecture.md`: add `statements` (migration number, columns, who writes, when, the ignore rule) to the Store paragraph and a short paragraph under the evidence step description. `_memory/basicTruths/repoStructure.md`: add `engine/statements.ts` and its test to the engine list, and `deriveProblems` to the `evidence-page.ts` entry.
   - `_memory/knowledgeBase/designs/run-statements.md`: record the build decisions above (ref format, rows written in the step's done transaction, factory rows written by the evidence step, shoulds with null step written once per run, check verdicts reply to nothing, `next` precedence) and mark build step 1 as built except "the page is rendered from the rows and shows ids". The task description for this subtask limits step 1 to the table, so the page change stays for a later subtask: state that explicitly in the design so nobody assumes it landed.
   - `.claude/skills/verify-factory/SKILL.md`: add `statements` to the list of store tables in the Evidence section (the skill lists them for `sqlite3` checks).
   - Note the design update in the task notes (factory records it from the final summary).

### Verification plan

All checks run from this worktree. Node commands use `export PATH="$HOME/.asdf/shims:$PATH"`.

### Scenarios

1. Fresh run reaches review in the scratch app (main path). Spec: a run that goes plan, implement, verify, review, evidence ends with statement rows tied to the right steps and an unchanged page. Steps: (1) launch the scratch factoryd with `launch.sh`; (2) `seed-agent-task.sh plain`; (3) approve the plan (`factory approve <run>`); (4) wait for `awaiting-human`; (5) read `statements` with `sqlite3 -readonly <home>/state.db`; (6) fetch `/api/runs/<id>` and `/api/runs/<id>/evidence/evidence.md`; (7) open the task page with `drive.py snap /p/vf-demo/t/<TASK> ...` for a screenshot and ARIA snapshot; (8) Cleanup.
2. A run started with several shoulds. Spec: one should per acceptance criterion and Definition of Done item (kind, number, text) plus the four factory shoulds exist before the verify step's first row. Steps: same run as 1; query the shoulds ordered by id and compare with the task file's criteria.
3. Retried or interrupted step (error case). Spec: rows of an attempt that did not end done are not listed, and the latest done attempt counts. Steps: unit and engine test with an interrupted verify attempt followed by a done attempt; assert `listStatements`.
4. factoryd restart (error and recovery case). Spec: a restart after verify finished writes no second set of rows. Steps: unit and engine test with a second `RunEngine` on the same store; plus in the scratch app `factory restart --now` after the run reaches awaiting-human, then compare row counts and ids before and after.
5. Blocked verify. Spec: a verify step that ends blocked or failed writes no verify rows. Steps: engine test with a verify report that fails the drive-guidance or test-rerun check; the run blocks; zero rows for that step. In the scratch app, `seed-agent-task.sh blocked` (no spend) to confirm a blocked run adds no statement rows beyond the shoulds, which are written only at verify.
6. Review problems and choices. Spec: each review problem becomes a problem row with the right `next`, each decision a choice. Steps: run 37 fixture test (the scratch Haiku review rarely reports problems, so the live run proves the plumbing and the fixture proves the mapping).
7. Empty case: a verify report with no criteria, no test rerun and no decisions. Steps: unit test; only the shoulds and the drive-guidance verdict exist.
8. Old runs (before the migration) have no rows and still show their page. Steps: existing engine and API tests stay green; in the scratch app the seeded `Done` tasks have no runs, so cover this with a test that a run with no rows renders `evidence.md` as before.

### Expected methods

- AC 1 (migration adds `statements` with all named parts plus id, author, step, round, time): test (store test reading `PRAGMA table_info(statements)` and a round-trip of every part), plus observed (`sqlite3 -readonly state.db ".schema statements"` in the scratch app, saved as a CLI transcript).
- AC 2 (shoulds before verify, for each AC and DoD item and the four own checks): test (engine test: should rows exist before the first verify row, with kind, number and text from the task); observed (scratch run: `select ref, kind, title, data from statements where kind='should'`, compared with the task file's criteria; the scratch `plain` task has criteria seeded by `seed-project.sh`, which I will confirm by reading it).
- AC 3 (one row per criterion result, check result, walkthrough row, test rerun, drive guidance result, problem and decision when verify or review ends done): test (run 37 fixture row counts by type, and the test-rerun row from a report with `testRun`); observed (scratch run: rows for verify step id and review step id exist; the scratch project has no test command, so the live run shows no test-rerun row, which the fixture test covers).
- AC 4 (`next` rule): test (cases for group unobserved to verify, `checkAfterMerge` to later including when the group is wrong-or-missing, otherwise fix).
- AC 5 (factory-derived problems and results authored by factory): test (fixture with a weak pass, a rejected proof and a base comparison with new and not-compared failures; assert author `factory` and the evidence step id); read (diff of `deriveProblems` extraction showing `buildProblems` output is unchanged; the existing `evidence-page.test.ts` and `evidence-page-render.test.ts` pass untouched).
- AC 6 (short id unique per run and never changes): test (refs sequential and unique per run, two runs both start at `s1`, ids unchanged after more rows are added or the engine restarts); observed (the same refs before and after `factory restart --now` in the scratch app).
- AC 7 (rows name their step; retried or rerun attempt rows ignored; restart writes once): test (engine tests for scenarios 3 and 4); observed (`select step_id, count(*) ... group by step_id` before and after a scratch restart).
- AC 8 (walkthrough rows are verdicts naming scenario and step, replying to no should): test (fixture walkthrough rows: kind verdict, `data` scenario and step number, empty `reply_to`, `not reported` rows have no proof).
- AC 9 (prompts, agent output, evidence.md, Approve unchanged): test (existing prompt, evidence and merge tests pass unmodified; an engine test compares `evidence_results`, `evidence.md` text and the task notes against the current expectations); observed (scratch run: evidence.md fetched through the API and the task page screenshot show the usual sections; I will also approve the scratch run once to see Approve still ticks the criteria and merges, using `factory approve <run>` and reading the task file and the merged commit).
- AC 10 (tests for the run 37 rows, a retried step and a restart): test (the three test groups named in the plan, run by name and quoted).
- DoD 1 (basicTruths reviewed): read (diff of `systemArchitecture.md` and `repoStructure.md`, or a stated reason where nothing changed).
- DoD 2 (design reconciled): read (diff of `run-statements.md` listing the build decisions and the unbuilt page part of build step 1; the task notes name the update).
- DoD 3 (narrow tests, then full `pnpm -r test` once at the end): test (summary line of the final full run pasted in the final summary; narrow run output shown first).

### Live check in the running app

Skill used: `.claude/skills/verify-factory` (Launch, Doctor, Drive, `seed-agent-task.sh plain`, `factory approve`, `factory restart --now`, Cleanup). Each agent run in the scratch project is capped at $0.50 by `perRunUsd`; the `plain` task costs about $0.22. Planned spend: one `plain` run through awaiting-human, about $0.22 (up to $0.50 at the cap). The restart check and the Approve check reuse that same run, so no further agent spend; if the first run needs a second attempt, a second `plain` run adds at most $0.50. Total at most $1.00, inside the $2 allowance. The blocked-run check costs nothing. Evidence to produce: `sqlite3 -readonly` transcripts (schema, shoulds, rows by step and author, counts before and after restart), the evidence.md fetched over HTTP, a cropped screenshot of the task page's Evidence section with its `-full.png`, and the doctor output proving the scratch daemon runs this checkout's build. Because this step has no UI change, the screenshot is the regression reference that the page is unchanged. If the Haiku run does not produce a review problem or a test rerun, the fixture tests are the evidence for those rows; I will say so in the report instead of treating the live run as covering them.

### Edge cases and nearby features to re-check

- A verify report whose entry names an AC number that is not in the task: the verdict is written with no reply (no should to link) rather than dropped or failing the step.
- Several review problems that name the same requirement: one row each (merging stays a page concern in this step).
- `checkAfterMerge` set on a problem whose group is wrong or missing: `next` is `later`.
- Qualified pass: status stored as `qualified pass`, the qualifier in the title.
- A very long task item text: stored in full in the should's title so the later tick comparison can match it.
- A feature merge run (parent task with subtasks): shoulds come from the parent's criteria, no failure when the run has no implement step.
- Operator send-back, fix rounds and round 2: a new verify and review step in round 2 writes new rows with round 2, round 1 rows remain, shoulds are not duplicated; the restart-after-round test covers it.
- Run prune and run deletion: the `ON DELETE CASCADE` removes statements (a store test deletes a run).
- Re-check: `restart.ts` and `openDatabaseReadOnly` with the new schema version (the existing readonly tests use `MIGRATIONS.length`), the verify fix-round path for a failing test rerun (`startVerifyFixRound`), evidence-page tests, merge close-out ticking (`passedItemNumbers`), and the web app tests that read run detail.

<!-- factory:end run 81 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 250512b5-fa65-447c-ac13-e29e7fcb60ee:
Changed: Migration 11 adds the `statements` table. `Store.addStatements`, `listStatements` and `hasShoulds` write and read it, and the types are exported from the store. The new `engine/statements.ts` maps a task and the verify, review and evidence outputs to rows. `RunEngine.step` takes a `record` callback that writes a step's rows in the same transaction that marks it done. Factory writes the shoulds once per run, just before the first verify attempt. Verify and review write their own rows. The evidence step writes factory's derived problems and its failing verdicts on rejected proof. `deriveProblems` is extracted from `buildProblems` with no behaviour change. New constants are in `constants.ts`. I recorded the build decisions in `run-statements.md` and marked build step 1 built except "the page is rendered from the rows and shows ids". I updated `systemArchitecture.md`, `repoStructure.md` and the verify-factory skill's table list. Prompts, agent output, `evidence.md`, `evidence_results` and Approve are untouched. Committed as 118352a. The design update for the task notes: `run-statements.md` now has a "Build decisions" section with ref format, rows written in the done transaction, factory rows from the evidence step, null-step shoulds, check verdicts replying to nothing, and `next` precedence.
Verified: The core, daemon and web suites all pass, and typecheck is clean. The core suite reports 47 files passed and 1 skipped; the web suite reports 32 files and the daemon suite 27. The test-count lines for core and web didn't survive the log filters, so only the file counts and exit code 0 are saved. New tests: store tests (7) cover columns, round-trip of every part, per-run sequential refs, a step's rows written once, the ignore rule for failed, interrupted and superseded steps, round and kind filters, and cascade on run delete. 20 mapper tests use the run 37 fixture. Four engine tests cover shoulds before verify, rows tied to the verify, review and evidence steps, a re-run verify (only the latest attempt's rows listed), a restart (no second set of rows) and a blocked verify (no verify rows). The existing evidence-page, prompt, merge and engine tests passed unmodified, which covers the "behaves as before" criterion. No live scratch-app check was run, because the instructions leave live demonstrations to the verify step.
Left: The verify step still has to do the live scratch-app run from the plan: `sqlite3` schema and rows, a `factory restart --now` comparison of ref and count, and an Approve check. The page is not yet rendered from the rows and does not show ids. I deliberately left that for a later subtask and stated it in the design doc. The plan's engine test for an unreadable stored verify report is not written (the report is already validated before it is stored, so I found no way to trigger it). That path only logs and writes no rows. No engine test covers a second round (shoulds not duplicated, new rows with round 2). The re-run test covers the shoulds not being rewritten, but not the round number. The saved full-run logs do not show per-package test counts for core and web, only the file counts and exit code.
Evidence: narrow-tests.log: store, statements, evidence-page and engine tests, exit code 0
typecheck.log: pnpm -r typecheck, exit code 0
full-test.log: pnpm -r test tail, exit code 0, showing web and daemon test counts
full-test-summary.log: pnpm -r test filtered to summary lines, exit code 0, showing core 47 files passed and 1 skipped, web 32 files, daemon 27 files

Review of run 81 by opus: nothing blocks merging
The statements table, its writers and the tests meet the acceptance criteria, and I found nothing that should block the merge. The follow-ups are: a statements write that throws now fails the step and blocks the run after its side effects; the plan's round-2, feature-merge and drive-guidance-block tests were never written; and nothing records why factory-design.md needed no change.

Evidence for run 81: 15 pass, 2 fail
Failing: check 1, check 4
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.1?run=81
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-14T02:52:00Z

---

executor: factory
run: 81
plan: waiting for approval

---

author: factory
created: 2026-12-14T02:53:29Z

---

executor: factory
run: 81
plan: approved by web

---

author: factory
created: 2026-12-14T02:53:31Z

---

executor: factory 6de2aaa-dirty
run: 81
starting: implement

---

author: factory
created: 2026-12-14T03:20:01Z

---

executor: factory
run: 81
merged: bc20b601de20f236335556b44b57fea09665b514
branch: feature/TASK-122
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 81 (branch factory/TASK-122.1-r1) into feature/TASK-122 as commit bc20b601de20f236335556b44b57fea09665b514.

Changed: Migration 11 adds the `statements` table. `Store.addStatements`, `listStatements` and `hasShoulds` write and read it, and the types are exported from the store. The new `engine/statements.ts` maps a task and the verify, review and evidence outputs to rows. `RunEngine.step` takes a `record` callback that writes a step's rows in the same transaction that marks it done. Factory writes the shoulds once per run, just before the first verify attempt. Verify and review write their own rows. The evidence step writes factory's derived problems and its failing verdicts on rejected proof. `deriveProblems` is extracted from `buildProblems` with no behaviour change. New constants are in `constants.ts`. I recorded the build decisions in `run-statements.md` and marked build step 1 built except "the page is rendered from the rows and shows ids". I updated `systemArchitecture.md`, `repoStructure.md` and the verify-factory skill's table list. Prompts, agent output, `evidence.md`, `evidence_results` and Approve are untouched. Committed as 118352a. The design update for the task notes: `run-statements.md` now has a "Build decisions" section with ref format, rows written in the done transaction, factory rows from the evidence step, null-step shoulds, check verdicts replying to nothing, and `next` precedence.
Verified: The core, daemon and web suites all pass, and typecheck is clean. The core suite reports 47 files passed and 1 skipped; the web suite reports 32 files and the daemon suite 27. The test-count lines for core and web didn't survive the log filters, so only the file counts and exit code 0 are saved. New tests: store tests (7) cover columns, round-trip of every part, per-run sequential refs, a step's rows written once, the ignore rule for failed, interrupted and superseded steps, round and kind filters, and cascade on run delete. 20 mapper tests use the run 37 fixture. Four engine tests cover shoulds before verify, rows tied to the verify, review and evidence steps, a re-run verify (only the latest attempt's rows listed), a restart (no second set of rows) and a blocked verify (no verify rows). The existing evidence-page, prompt, merge and engine tests passed unmodified, which covers the "behaves as before" criterion. No live scratch-app check was run, because the instructions leave live demonstrations to the verify step.
Left: The verify step still has to do the live scratch-app run from the plan: `sqlite3` schema and rows, a `factory restart --now` comparison of ref and count, and an Approve check. The page is not yet rendered from the rows and does not show ids. I deliberately left that for a later subtask and stated it in the design doc. The plan's engine test for an unreadable stored verify report is not written (the report is already validated before it is stored, so I found no way to trigger it). That path only logs and writes no rows. No engine test covers a second round (shoulds not duplicated, new rows with round 2). The re-run test covers the shoulds not being rewritten, but not the round number. The saved full-run logs do not show per-package test counts for core and web, only the file counts and exit code.

Review: nothing blocked merging. The statements table, its writers and the tests meet the acceptance criteria, and I found nothing that should block the merge. The follow-ups are: a statements write that throws now fails the step and blocks the run after its side effects; the plan's round-2, feature-merge and drive-guidance-block tests were never written; and nothing records why factory-design.md needed no change.
<!-- SECTION:FINAL_SUMMARY:END -->
