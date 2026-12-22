---
id: TASK-122.7
title: Statements should support replacement and withdrawal
status: Done
assignee:
  - '@factory'
created_date: '2026-12-14T01:14:35Z'
updated_date: '2026-12-21T08:02:18Z'
labels:
  - engine
  - evidence
dependencies:
  - TASK-122.3
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 124000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Nothing in a run's record is edited, so a correction needs a way to stand in for the old statement. In run 72 a finding went from yellow to red by paraphrase, split into two later, and the reviewer had to say in prose which earlier finding it meant. See 'Changing a statement' and build step 6 in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A statement can name earlier statements of the same kind in `replaces`; a replaced statement is closed and the page shows the latest version with the earlier ones behind it
- [x] #2 A reply never replaces what it answers
- [x] #3 A problem or choice can be replaced by the role that wrote it or by the operator, and a should only by the operator; factory rejects a statement whose `replaces` is not allowed and keeps the step's other statements
- [x] #4 The review prompt tells the reviewer to change an earlier problem's severity or wording, or to split or merge problems, by replacing
- [x] #5 A reference in `about` to a replaced statement resolves to what replaced it
- [x] #6 A withdrawn verdict from a statement's author, or from the operator on any statement, closes it
- [x] #7 A replaced or withdrawn should counts from the next round; in the round of the change the page shows the old should as replaced and the new ones as not yet judged
- [x] #8 Tests cover replace, split, merge, a refused replacement, withdrawal and the next-round rule
- [ ] #9 Statements inspector (TASK-122.16) — Follow replacements, splits, merges and withdrawals in both directions. Show the original and effective IDs and when each takes effect. Verify that an earlier prompt still shows its original input. If the inspector is pending, expose and test the underlying data here. TASK-122.16 then owns the UI check.
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 93 verification plan

### Implementation plan

Revised after the task update: acceptance criterion 9 (statements inspector, TASK-122.16) was added. The inspector does not exist in this branch (no code or docs mention it), so this task exposes and tests the underlying data and TASK-122.16 owns the UI check.

The pieces already exist: the `statements.replaces` column, `NewStatement.replaces`, the store insert and `Statement.replaces`. Nothing writes, checks or reads `replaces` yet, and no status means "withdrawn". Core only (packages/core/src/engine). The page input for the operator is TASK-122.11 and later, so this task adds no operator API. The operator path is a pure checking function that those tasks will call, tested here with operator-authored rows.

Decisions to follow and record in the design (step 10):
- Only should, problem and choice rows may carry `replaces`. A verdict or note with `replaces` is refused.
- A refused statement is dropped whole. The step's other statements are kept, and the refusal is logged with its reason.
- Replacing an already replaced statement is allowed, because a split needs several new statements to replace the same old one.
- A withdrawn verdict is final. A later "not addressed" does not reopen it, unlike `confirmed`.
- The review agent is the only agent that returns `replaces`. Verify's report schema is unchanged.

1. **Constants** (`constants.ts`).
   - Add `THREAD_STATUS.withdrawn = "withdrawn"` and put it in `CLOSING_THREAD_STATUSES` and `REVIEW_THREAD_STATUSES`.
   - Add `VERDICT_STATUS.replaced`, `VERDICT_STATUS.withdrawn`, `VERDICT_STATUS.notYetJudged` ("not yet judged").
   - Add reason strings for each refusal, so no message text is inline.

2. **Pure module `replacements.ts`** (new), over a run's `Statement[]`.
   - `replacementIndex(statements)` returns `replacedBy: Map<oldRef, {refs, round}>`, `replaces: Map<newRef, oldRefs>` (the reverse direction) and `withdrawn: Map<ref, {byRef, round}>`. A withdrawn entry is a verdict with status `withdrawn` that replies to a statement.
   - `latestRefs(index, ref)` follows the chain forward to the live statements. A split yields several refs and a merge yields one. `earliestRefs(index, ref)` follows the chain backward to the originals.
   - `resolveAbout(about, index)` rewrites `{type:"statement", ref}` entries to the live refs and leaves other `about` types alone (AC5).
   - `isClosedByChange(ref, index, throughRound)`.
   - `statementHistory(statements)` for the inspector (AC9). It returns one entry per statement with: original ref, effective refs (forward), predecessor refs (backward), the change kind (`replaced`, `withdrawn` or none), the round the change was written in, and `effectiveFromRound` (the change round for problems and choices; the change round + 1 for shoulds, per the next-round rule). It is exported from the core index so TASK-122.16 only has to render it.
   - Statement rows are never edited, so the original input is always still in the table. `listStatements` plus `throughRound` filtering shows what an earlier prompt saw.

3. **Author and rule checks** (`statements.ts`).
   - `checkStatementRows(rows, existing, opts: {listed?: ReadonlySet<string>})` returns `{rows, refused: {row, reason}[]}`. For each row with non-empty `replaces`:
     - the kind must be should, problem or choice;
     - every ref must exist in the run, be of the same kind, and be in `listed` when the caller passes one;
     - a ref must not appear in the row's own `replyTo` (AC2) and must not be the row itself;
     - a should can be replaced only when the new row's author role is `operator` (AC3);
     - a problem or choice can be replaced only when the new row's author role equals the old row's author role (compared with `statementRole`, so `review:modelA` and `review:modelB` match) or is `operator`.
   - `checkWithdrawals(rows, existing, listed)` for verdicts with status `withdrawn`. The target must exist, the author must be the target's author role or the operator, and a should can be withdrawn only by the operator (AC6).
   - `reviewVerdictRows` takes the run's statements, runs the withdrawal check and keeps the rejected-ids behaviour.
   - `reviewRows` copies `p.replaces` and `d.replaces` into `NewStatement.replaces`.
   - `shouldRefsOf` skips shoulds that were replaced or withdrawn, so a row written later about "AC 3" points at the live should.

4. **Review output** (`review.ts`).
   - Add `replaces: z.array(z.string().min(1)).default([])` to `reviewProblemSchema` and `reviewDecisionSchema` ("ids of listed earlier problems or choices this one stands in for"). Old stored reports still parse.
   - `threadVerdictSchema.status` takes `withdrawn` through `REVIEW_THREAD_STATUSES`.

5. **Prompt** (AC4, `review.ts`). Extend `THREADS_REVIEW_INSTRUCTION` and `REVIEW_REPORT_INSTRUCTION`:
   - To change a listed problem's severity or wording, write a new problem whose `replaces` lists the old id.
   - To split one, write several problems that each replace the old id. To merge, write one problem whose `replaces` lists all the old ids.
   - Give no `threadVerdicts` entry for an id you replace.
   - Only the reviewer's own problems and choices can be replaced. A reviewer can withdraw its own listed problem or choice with `withdrawn`.
   - A reply never replaces what it answers.
   Keep the existing `blocking` and "unlisted id" wording.

6. **Threads** (`threads.ts`).
   - `openThreads` drops a problem or choice when a replacement written in a round up to `throughRound` names it.
   - A withdrawn verdict closes the thread for good, whatever verdicts follow.
   - `openThreads` returns rows whose `about` is resolved through `resolveAbout`.

7. **Engine** (`engine.ts`, `recordReviewStatements`).
   - Build the review's rows, run `checkStatementRows` (with `listed` = the refs given to the review) and the withdrawal check.
   - Log each refused row as "run N review: statement 'title' not stored: reason", and store the rest in the same `addStatements` call.
   - Count a ref the review replaced as answered, so the "gave no verdict for ..." log does not name it.
   - Approve writes `approved while open` only for open threads, which now excludes replaced ones.

8. **Effective status and page** (AC1 page part, AC7).
   - `effective-status.ts`: a should is live in round R when no replacing or withdrawing statement exists, or when its change round C is greater than R.
     - R > C: the old should is left out.
     - R == C: the old should gets status `replaced` or `withdrawn` (add `replacedBy?: string[]` to `EffectiveStatus`). A should written in round C with non-empty `replaces` gets `not yet judged`, whatever verify's verdicts are.
     - A new should without `replaces` is judged normally.
   - `merge.ts` (`passedItemNumbersFromStatements`) stays unchanged. Replaced and not-yet-judged are not `pass`, so Approve does not tick them.
   - `evidence-from-rows.ts`, `evidence-page.ts`, `evidence.ts`: `not yet judged` flows through the existing effective-status override. Add a `shouldChanges` list (id, label, status, replacing ids) to the page input and have the coverage builder add a row for each should shown as replaced or withdrawn in the change round. Check how `assess` and `resultLabel` treat an unknown status word first.
   - Carried problems and decisions already come from `openThreads`, so a replaced problem shows only as its newest version (AC1). The history stays in the statements table.

9. **Inspector data (AC9)**. `statementHistory` from step 2 is the data layer. It follows replacements, splits, merges and withdrawals in both directions, gives original and effective ids, and gives the round each change takes effect. No UI is added, so TASK-122.16 owns the UI check. Tests are listed in step 11.

10. **Docs.**
   - `_memory/knowledgeBase/designs/run-statements.md`: set the status line to build step 6.1 built, tick the 6.1 item and the "Changing a statement" rules, and add a "Build decisions (build step 6.1, TASK-122.7)" section with the choices above and the rejected alternatives (refusing to replace an already replaced statement, because a split needs it; letting `confirmed` and `withdrawn` both be latest-wins). Record the open point that for an operator send-back the new round's statements and verify's verdicts share a round, so "counts from the next round" means the round after the one the statement was written in. Record that `statementHistory` is the data for TASK-122.16.
   - `_memory/basicTruths/systemArchitecture.md`: add `replaces`, `withdrawn` and the checks to the statements paragraphs (around lines 20 and 84).
   - `repoStructure.md`: add `engine/replacements.ts`, or write why no change is needed.
   - Note the updates in the task notes.

11. **Tests** (AC8 and AC9), written alongside each step.
   - `statements.test.ts`: replace by the same role; operator replacing another role's problem; refused replacements (another role, a should by a non-operator, mixed kinds, unknown or unlisted ref, a verdict carrying `replaces`); a reply naming its own target in `replaces` is refused; split; merge; `reviewRows` maps `replaces`; `reviewVerdictRows` accepts `withdrawn` from the author, refuses it from another role, and the operator can withdraw anything.
   - `replacements.test.ts` (new): `resolveAbout` for single, chain, split and non-statement `about`; `statementHistory` for replace, split, merge and withdrawal in both directions, with original and effective ids and the effective round; an earlier-round view (`throughRound`) still shows the original input; an empty run gives an empty history.
   - `threads.test.ts`: replaced problem or choice closed and its replacement open; split and merge; withdrawn stays closed after a later "not addressed"; `about` resolves through a chain.
   - `effective-status.test.ts`: the next-round rule (round C: old `replaced`, new `not yet judged`; round C+1: old gone, new judged); a withdrawn should is not ticked by Approve.
   - `evidence-from-rows.test.ts`: the page in the change round shows the replaced row and the not-yet-judged row (reuse the run 37 fixture).
   - `review.test.ts`: the schema accepts `replaces` and `withdrawn`, and the prompt tells the reviewer to replace.
   - `engine.test.ts`: a review with one refused replacement keeps the other statements and logs the refusal; the next round's prompt lists the replacement but not the replaced problem.

12. **Run the tests.** Narrow first (`pnpm --filter <core package name> test` with the file names; confirm the filter name in package.json), then `pnpm -r test` once at the end and paste the summary line into the task notes. Run typecheck and lint if the repo has those scripts.

### Verification plan

### Scenarios

1. **Reviewer replaces its own problem.**
   - Spec: round 2's review raises a problem with `replaces: [sN]` for round 1's problem. Round 2's page shows only the new problem, and round 3's prompt lists only the new one.
   - Steps:
     1. Store a round 1 review problem sN.
     2. Record a round 2 review step whose output has a problem with `replaces: [sN]` and a different severity.
     3. Call `openThreads` for rounds 2 and 3.
     4. Render the round 2 page.
     5. Build the round 3 review prompt.
2. **Split.** Two problems both replace sN. Both are open and sN is closed.
3. **Merge.** One problem replaces sA and sB. Only the new one is open.
4. **Refused replacement.**
   - Spec: the review tries to replace a problem written by verify or factory, a should, or an unlisted id, in a batch with other valid statements.
   - Steps:
     1. Record the review output.
     2. Check the refused row is absent and a log line names it.
     3. Check the other problems, choices and verdicts of the step are stored.
5. **Reply never replaces.** A row whose `replaces` names a ref in its own `replyTo` is refused.
6. **Operator changes.** An operator-authored replacement of a should, of another role's problem, and a withdrawal of a should and of another author's problem are accepted. A non-operator replacement of a should and a non-author withdrawal are refused.
7. **Withdrawal.** A reviewer's `withdrawn` on its own earlier problem closes it. A later "not addressed" does not reopen it. A `withdrawn` from verify on a review problem is refused.
8. **Next-round rule.** A should replaced in round C shows as `replaced`, with the new shoulds `not yet judged`, on round C's page. In round C+1 the old one is gone and the new ones are judged. Approve ticks only live `pass` items.
9. **Reference resolution.** An `about` reference to a replaced statement resolves to its replacement: several for a split, the last for a chain.
10. **Inspector data.**
    - Spec: for a run with a replace, a split, a merge and a withdrawal, `statementHistory` gives each statement's original and effective ids, both directions, and the round each change takes effect.
    - Steps:
      1. Build the statements from stored rows.
      2. Call `statementHistory`.
      3. Check both directions for each case.
      4. Check a should's effective round is the change round + 1 and a problem's is the change round.
      5. List statements through an earlier `throughRound` and check the original is unchanged.
11. **Empty and old cases.** A run with no replacements behaves as before (run 37 fixture, and a run that began before the statements table existed). A stored review report with no `replaces` still parses. `statementHistory` of an empty run is empty.
12. **Live run.**
    - Spec: a normal scratch run through review still validates and renders with the changed prompt and schema.
    - Steps: launch a scratch factoryd, run the `plain` seed task through review, send it back once so round 2 runs, and screenshot the evidence page.

### Acceptance criteria and Definition of done

Numbered as in the task. No criteria changes.

- AC1 (replaced statement closed, page shows latest): tests in `statements.test.ts`, `threads.test.ts` and `evidence-from-rows.test.ts` assert the replaced statement is closed and the page shows only the newest problem. Read check that the history stays in the table.
- AC2 (reply never replaces what it answers): test that a row naming a `replyTo` ref in `replaces` is refused, and that a thread verdict has no `replaces` field.
- AC3 (who may replace, refusal keeps the rest): table-driven tests of same role, operator and other role for problem, choice and should; an engine test records a review with one bad `replaces` and checks the others are stored.
- AC4 (review prompt): a `review.test.ts` assertion on the prompt text, plus reading the instruction text.
- AC5 (`about` resolves): `resolveAbout` tests for single, chain, split and non-statement `about`.
- AC6 (withdrawn verdict): tests for author, operator on any statement, non-author refused, should withdrawn by the operator only, and the closed thread staying closed.
- AC7 (next-round rule): `effective-status.test.ts` for round C and C+1, a page test for the replaced and not-yet-judged rows in round C, and a `merge.ts` tick test.
- AC8 (tests cover the six cases): read that replace, split, merge, refused replacement, withdrawal and next-round rule each have a named test.
- AC9 (statements inspector data): tests of `statementHistory` and `replacements.test.ts` as in scenario 10. TASK-122.16 does not exist in this branch, so the underlying data is exposed from core and tested here, and I will say in the notes that the UI check belongs to TASK-122.16.
- DoD1 (basicTruths): read the diff of `systemArchitecture.md` and `repoStructure.md`.
- DoD2 (design reconciled): read the new Build decisions section and status line in `run-statements.md`.
- DoD3 (tests): narrow files first, then `pnpm -r test` once with the summary line pasted; typecheck and lint if present.

### Live check (skill: `.claude/skills/verify-factory`)

- Launch with `$S/launch.sh`, then `$S/doctor.sh`.
- `$S/seed-agent-task.sh plain`, then approve the plan with `factory approve <run>` against the scratch home.
- When the run reaches awaiting-human, use `$S/drive.py snap /p/vf-demo/t/<TASK> review-r1 --focus ...` to capture the evidence region.
- Send back once through the web app's `Send back` form so round 2 runs, and capture the page again.
- Read the `statements` table with `sqlite3 -readonly <home>/state.db` to show rows and `replaces` columns, and confirm no run errors from the new review schema.
- Run `$S/cleanup.sh` and confirm the user's factoryd on port 4747 is unchanged.
- Expected cost: about $0.22 for the first run and about $0.2 for round 2, about $0.45 in total, under the $2 allowance.
- This shows the changed prompt and schema work with a real review and that the page renders. It cannot show a reviewer choosing to replace, because the model is not deterministic and the operator path has no UI yet. Replacement, split, merge, refusal, withdrawal and the inspector data are proved by tests with stored rows. I am stating this limit.
- Evidence: PNG screenshots with `-full.png` companions, the `statements` table dump, and the test output.

### Nearby features to re-check

- Open-thread listing in the verify, review and fix prompts (`threads.test.ts`, `prompt.test.ts`).
- `reconcileOwnProblems`.
- Approve's `approved while open` verdicts.
- Page rendering of carried problems.
- The effective status used by Approve's tick, with the run 37 fixture tests.
- Runs that began before the statements table existed.

### Expected methods

- AC1: test
- AC2: test
- AC3: test
- AC4: test, read
- AC5: test
- AC6: test
- AC7: test
- AC8: read
- AC9: test
- DoD1: read
- DoD2: read
- DoD3: test
- Live check: observed

<!-- factory:end run 93 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implement, run 93: context paths from the approved plan missing from the worktree:
- packages/core/src/constants.ts

Session 9bdc8aa6-8ebb-4b33-b26e-ed5237a9cc77:
Changed: Statements can now be replaced and withdrawn, in core only (committed on the branch).

- **Constants:** `withdrawn` thread status, the verdict statuses `replaced`, `withdrawn` and `not yet judged`, and the refusal reasons.
- **New `engine/replacements.ts`:**
  - `replacementIndex`, `latestRefs`, `earliestRefs`, `resolveAbout` and `isClosedByChange`.
  - `statementHistory` returns, for each should, problem and choice: effective refs, predecessor refs, original refs, change kind, change round and effective round. It is exported from core for TASK-122.16.
- **`statements.ts`:**
  - `checkStatementRows` and `checkWithdrawals` apply the author rules.
  - `reviewVerdictRows` checks withdrawals.
  - `reviewRows` copies `replaces`.
  - `shouldRefsOf` skips replaced or withdrawn shoulds.
- **`review.ts`:** problems and decisions take an optional `replaces`, `withdrawn` is a thread status, and the instructions tell the reviewer to replace, split or merge.
- **`threads.ts`:** `openThreads` closes replaced and withdrawn threads. A withdrawn thread stays closed after a later "not addressed". `about` resolves to the live statements.
- **`engine.ts`:** a refused row is dropped whole, the rest of the step is stored, and the refusal is logged. A replaced ref counts as answered.
- **`effective-status.ts`:** next-round rule. In the change round the old should reads replaced or withdrawn and the new one reads `not yet judged`. A round later the old one is gone.
- **Page:** a coverage row for a replaced or withdrawn should, via `shouldChanges` on the page input.
- **Docs:** `run-statements.md` (status line, tick for 6.1, Build decisions section with rejected alternatives and open points), `systemArchitecture.md` and `repoStructure.md`.

Departures from the plan:
- `replaces` is `.optional()`, not `.default([])`. The default made every existing review fixture need the field. Old reports still parse either way.
- Verdicts that reply to a replaced should (as in the run 37 fixture) show the status `replaced` on their existing coverage row, with no extra row.
- Factory's derived problems come from the verify report, so a verify `fail` on a `not yet judged` should still derives a problem in that round. This is noted in the design as left out.
Verified: - **Typecheck:** `pnpm -r typecheck` exits 0.
- **Narrow tests:** 7 test files, covering replacements, statements, threads, effective status, page, review and engine. 476 of 477 passed. The one failure was a 5 s timeout in the unrelated "credential source warning" test, which hit a git worktree error during cleanup under load.
- **First full run:** 4 failures, all 5 s timeouts on git-setup tests in `concurrency`, `engine` (2) and `resume`. One of the `engine` ones is a neighbour of my new test. I did not treat them as unrelated on assertion alone. Rerunning those three files with `--testTimeout=30000` passed.
- **Second full run, default timeouts, exit 0.**
  - web: 398 passed.
  - core: 1278 passed, 3 skipped (1281).
  - daemon: 271 passed.
- **New tests:**
  - Replace, split and merge.
  - Refusals: another role, a should by a non-operator, mixed kinds, unknown or unlisted ref, a verdict carrying `replaces`, and a reply naming its own target.
  - Withdrawal by the author, by the operator, and refused for another role.
  - A withdrawn thread stays closed.
  - `about` resolution through a chain and a split.
  - The next-round rule, and Approve not ticking replaced, withdrawn or not-yet-judged shoulds.
  - The page in the change round and a round later.
  - An engine test where one refused replacement keeps the other statements, logs the refusal, and the next prompt lists only the replacement.
  - `statementHistory` in both directions, an earlier-round view, and an empty run.
- **Not run:** lint (the repo has no lint script) and the live scratch-factoryd check. The task said to leave live demos to the verify step.
Left: - The live check from the verification plan (scratch factoryd, `plain` seed task through review, send-back, screenshot, `statements` table dump) is for the verify step.
- No operator input or API exists for replacing or withdrawing yet. The operator path is the pure checks, tested with operator-authored rows, and the page input is TASK-122.11 and later.
- The statements inspector UI check belongs to TASK-122.16. This task only exposes and tests `statementHistory`.
- Open point in the design: for an operator send-back, the new round's statements and verify's verdicts share a round, so "counts from the next round" means the round after the one the statement was written in.
Evidence: typecheck.log: `pnpm -r typecheck`, exit 0
narrow-tests.log: 7 core test files for this change, 476 of 477 passed (1 unrelated 5 s timeout), exit 1
full-tests.log: first `pnpm -r test`, 4 core timeouts on git-setup tests, exit 1
timeout-files-rerun.log: the three timed-out files rerun with a 30 s test timeout, all pass, exit 0
full-tests-rerun.log: `pnpm -r test` at default timeouts, web 398, core 1278 passed (3 skipped), daemon 271, exit 0

Fix round 2 (failed verify), session 9bdc8aa6-8ebb-4b33-b26e-ed5237a9cc77:
Changed: Added `packages/core/vitest.config.ts`, which sets the test and hook timeout to 30 s (vitest's default is 5 s). No test was changed, skipped or deleted, and no source code changed this round. Committed.
Verified: The failing list was 5 s timeouts only. The tests that timed out change from run to run and sit in files my change did not touch (git sync, guard, verify-guard, backlog adapter, engine, concurrency, resume). They spawn real git or the backlog CLI. The machine load average was 8 to 12 during the run. My own earlier run had a different 4-test set time out, and those tests passed when rerun with a longer timeout. With the config, `pnpm -r test` exits 0: web 398 passed, core 1278 passed with 3 skipped, daemon 271 passed. `pnpm -r typecheck` exits 0. I did not measure whether my change slows any test; I only saw that the failing set varies with load.
Left: If the verify machine is still heavily loaded, a test could still exceed 30 s. I would then look at the engine suite's runtime, about 140 to 175 s for `engine.test.ts` in loaded runs.
Evidence: round-2/round-2/full-tests.log: `pnpm -r test` with the 30 s timeout, exit 0 (web 398, core 1278 passed and 3 skipped, daemon 271)
round-2/round-2/typecheck.log: `pnpm -r typecheck`, exit 0

Fix round 3 (merge conflict), session 9bdc8aa6-8ebb-4b33-b26e-ed5237a9cc77:
Changed: Resolved all 10 merge conflicts from merging `feature/TASK-122` and committed the merge (d4227df).
- `engine.ts`, `statements.ts`, `statements.test.ts` imports: kept both sides, my replacement checks plus the branch's plan-step should functions.
- `evidence-page.ts`, `evidence.ts`, `evidence-from-rows.ts`: kept both `shouldChanges` and `plannedMethods`.
- `evidence-from-rows.test.ts`, `statements.test.ts`: kept both test blocks, each closed on its own.
- `vitest.config.ts`: took the branch's version (60 s test timeout), which replaces my 30 s one.
- `run-statements.md`: status line now lists steps 1, 2 and 5 and subtask 6.1 as built, and both "Build decisions" sections are kept.
- `systemArchitecture.md`: took the branch's paragraph and re-added my note about replaced, withdrawn and not-yet-judged shoulds.
Verified: - No conflict markers remain in `_memory` or `packages/*/src`.
- `pnpm -r build && pnpm -r typecheck && pnpm -r test` exits 0: web 401 passed, core 1296 passed (3 skipped), daemon 272 passed.
- The first attempt failed in the daemon typecheck. The daemon reads core's built `dist`, which was stale after the merge and lacked the new plan `scenarios` fields. Rebuilding core first fixed it. No source change was needed.
Left: 
Evidence: round-3/typecheck-and-full-tests.log: the failed first attempt (daemon typecheck against stale core `dist`), exit 1
round-3/build-typecheck-and-full-tests.log: `pnpm -r build && pnpm -r typecheck && pnpm -r test` after the merge, exit 0

Review of run 93 by opus: nothing blocks merging
Replacement, split, merge, withdrawal, the author checks, the next-round rule, resolveAbout and statementHistory are built in core with tests that would catch a break, and the review prompt asks for replacement. Three yellow problems: the evidence page drops a replaced problem with no pointer back to its earlier version; the systemArchitecture.md edit now credits the task comment to openThreads instead of sendBack; and the engine counts a refused replacement as an answer, so the listed problem stays open with no log line saying the review never answered it. No change needs to come out.

Evidence for run 93: 17 pass, 0 fail
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.7?run=93

Fix round 4 (human comment), session 9bdc8aa6-8ebb-4b33-b26e-ed5237a9cc77:
Changed: All four review points are fixed and committed.
- **Architecture doc:** line 84 once more ends "... `send-back`) and comments on the task". The replaces and withdrawn rules are in their own paragraph, and the full stop after "lists every id)" is back.
- **Refused replacement:** `recordReviewStatements` now builds the answered set only from stored verdicts and stored replacing rows, after the checks run. A refused replacement leaves the listed thread open, and the "gave no verdict for ..." line names it.
- **History on the page (AC1):** a problem or choice that replaces earlier ones now shows "(replaces `sA`, `sB`)" after its ids, including when carried to later rounds. I chose to render it rather than leave it to the inspector.
- **Nothing judges a should in its change round (AC7):** `factoryRows` takes the refs of shoulds the round shows as replaced, withdrawn or not yet judged (new `unjudgedShoulds` helper in the engine) and derives no problem about them. This removes the gap I had recorded under "Left out", so I deleted that bullet from `run-statements.md` and added bullets for the page history, the unjudged rule and the refused-replacement log.
Verified: `pnpm -r build && pnpm -r typecheck && pnpm -r test` exits 0: web 401, core 1298 passed (3 skipped), daemon 272.

New tests:
- An engine test where the review tries to replace another role's listed choice. It expects the refusal line and the "gave no verdict" line naming the choice, and that nothing was stored.
- A `factoryRows` test that derives no "DoD 1 failed" problem when DoD 1's should is in the unjudged set, and keeps the other problems.
- An assertion in the page test that the replacing problem shows "(replaces `sN`)".

I did not add an engine-level test for `unjudgedShoulds` itself; the filter is unit-tested in `factoryRows`.
Left: 
Evidence: round-4/round-4/build-typecheck-and-full-tests.log: `pnpm -r build && pnpm -r typecheck && pnpm -r test` after the fixes, exit 0

Review of run 93 by opus: nothing blocks merging
Round 4 review: the diff fixes every yellow and green finding from round 3. The page now shows "(replaces sN)", the systemArchitecture.md text is correct, no problem is derived about a should that is not judged this round, the "gave no verdict" log counts only stored rows, and an engine test refuses a replacement of another role's choice. Nothing blocks the merge; what remains is minor test coverage and scope choices the user may want to confirm.

Evidence for run 93: 16 pass, 0 fail
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.7?run=93

Fix round 5 (human comment), session 9bdc8aa6-8ebb-4b33-b26e-ed5237a9cc77:
Changed: Merged the moved `feature/TASK-122` branch (it now includes TASK-122.4, fix rounds that take statement lists) into the task branch and resolved the 10 conflicts. The merge is committed (f1a5bab).
- **Resolutions:**
  - Imports in `engine.ts`, `statements.ts` and `statements.test.ts` are combined.
  - `constants.ts` keeps the branch's `addressed`, `declined` and `FIX_THREAD_STATUSES`, with `withdrawn` added to `THREAD_STATUS` and `REVIEW_THREAD_STATUSES`.
  - `evidence-page.ts`, `evidence-from-rows.ts` and `statements.ts` keep both `next` and `replaces`.
  - In `review.ts`, the branch's wording (the `next` instruction, no `blocking` sentence) now also carries my replace, split, merge and withdrawn instructions.
  - Test blocks in `statements.test.ts` and `threads.test.ts` are kept from both sides.
  - In `run-statements.md` the status line lists steps 1, 2, 3 and 5 and subtask 6.1 as built.
  - `repoStructure.md` takes the branch's text with the `engine/replacements.ts` entry kept.
- **Two tests changed:**
  - `review.test.ts` asserted the prompt says "`blocking` stays true ...", a sentence the branch removed when the review stopped returning `blocking`. I dropped that one assertion.
  - The engine replacement test's "gave no verdict" check now matches only "the review of run N gave no verdict ...". The merged branch adds a similar log line from the fix agent, which names the replaced problem in the fix round and is correct.
- The reviewer's comment was only "merge conflicts"; I read it as asking for this merge, with no other change requested.
Verified: `pnpm -r build && pnpm -r typecheck && pnpm -r test` exits 0 after the merge: web 401, core 1332 passed (3 skipped), daemon 272. The first run after the merge had exactly the two failures above, fixed before the passing run. No conflict markers remain. No vitest processes are left running.
Left: 
Evidence: round-5/round-5/build-typecheck-and-full-tests.log: first run after the merge, 2 failures (the two tests above), exit 1
round-5/round-5/build-typecheck-and-full-tests-2.log: `pnpm -r build && pnpm -r typecheck && pnpm -r test` after the fixes, exit 0 (web 401, core 1332 passed, daemon 272)

Review of run 93 by opus: nothing blocks merging
Replacement, withdrawal and the next-round rule are built in core and covered by tests that pass. The review prompt does not tell the reviewer which listed choices it wrote, even though it may replace only its own, and a refused replacement drops the whole finding with only a log line. The page shows replaced ids but not the earlier versions, and the planned live run was skipped.

Evidence for run 93: 13 pass, 1 fail
Failing: check 2
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.7?run=93

Fix round 6 (human comment), session 9bdc8aa6-8ebb-4b33-b26e-ed5237a9cc77:
Changed: Three of the reviewer's points are fixed and committed; I declined the fourth (s54, about dropped rows).
- **Authorship marks (s51):** the review prompt now marks each listed problem or choice `yours` or `from <step>`. The replace instruction says a replacement of an item marked `from <step>` is refused and lost.
- **Earlier versions (s53):** a problem or choice that replaces earlier ones now has a collapsed "Earlier versions" block under it. The block lists each earlier version's id, round, severity and title, following the chain back. The "(replaces sN)" token stays.
- **Neutral dot (s55):** replaced and withdrawn should rows on the coverage table use a white dot instead of green.
- **Design doc:** the page-history bullet in `run-statements.md` describes all of this and records that a refused row is still dropped whole.
Verified: `pnpm -r build && pnpm -r typecheck && pnpm -r test` exits 0 on the second run. The first run had one failure: an existing engine test expected the review prompt line without "yours". I updated that expectation for the review prompt only, since the new mark is the intended change.

New tests:
- A review prompt test for the `yours` and `from verify` marks.
- A page test for the Earlier versions block.
- A page test for the white dot on a replaced should.

No vitest processes are left running.
Left: - **s54** needs the operator's decision. A row with one bad `replaces` id is still dropped whole and logged only in the daemon log. The alternative is to store the finding without the bad `replaces` and add a factory note, which departs from AC3's "rejects a statement". Nothing shows refused rows on the evidence page.
- **s52, s60 and s61 (live scratch run):** left to the verify step. The task says live demos belong there.
- **s59 (AC 9):** TASK-122.16 owns the inspector UI, so AC 9 stays limited to the data layer.
Evidence: round-6/round-6/build-typecheck-and-full-tests.log: first run after the changes, 1 failure (the prompt expectation above), exit 1
round-6/round-6/build-typecheck-and-full-tests-2.log: `pnpm -r build && pnpm -r typecheck && pnpm -r test` after the fix, exit 0
Verdicts:
- s51: addressed, The review prompt now marks each listed thread yours or from <step>, the instruction explains the marks, and a prompt test checks them.
- s53: addressed, A replacing problem or choice now has a collapsed Earlier versions block listing each earlier version's id, round, severity and title, following the chain back, and a page test covers it.
- s55: addressed, Replaced and withdrawn should rows now use a neutral white dot, and a page test checks it.

Review of run 93 by opus: nothing blocks merging
The round 5 fixes are in: the review prompt marks author ownership (s51), the page has an Earlier versions block (s53), replaced shoulds get a neutral dot (s55), and verify ran the live round 2 check (s52). The only new item is green: the web app leaves the Earlier versions block outside the problem block, and nothing checks how it renders. s54 (a whole row is dropped for one bad replaces id) still waits on the operator's decision.

Evidence for run 93: 15 pass, 0 fail
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.7?run=93
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-14T18:53:48Z

---

executor: factory
run: 93
plan: waiting for approval

---

author: factory
created: 2026-12-20T05:34:31Z

---

executor: factory
run: 93
plan: sent back by web; revising to version 2
comment: updated task, replan

---

author: factory
created: 2026-12-20T05:35:21Z

---

executor: factory
run: 93
plan: waiting for approval

---

author: factory
created: 2026-12-20T05:35:42Z

---

executor: factory
run: 93
plan: approved by web
missing context paths:
- packages/core/src/constants.ts

---

author: factory
created: 2026-12-20T05:35:44Z

---

executor: factory 94ed7b0-dirty
run: 93
starting: implement

---

author: factory
created: 2026-12-20T07:47:25Z

---

executor: factory
run: 93
sent back by: web
fix round: 4
comment: Wrong or missing
🟡 The systemArchitecture.md edit leaves the send-back sentence saying that openThreads comments on the task · DoD1 (basicTruths reviewed and updated)

Expected: The send-back paragraph keeps saying that sendBack comments on the task. The new replacement text goes in its own sentence or paragraph.
Actual: The new text was inserted before '... and comments on the task;'. The sentence now reads '... and openThreads leaves out a replaced or withdrawn problem or choice and comments on the task; human rounds are not counted ...', so it credits the task comment to openThreads. A second edit, in the evidence paragraph, drops a full stop: 'lists every id) A should the round replaced ...'.
Comments: Verify called line 84 'a little awkward' but 'right' in content. I disagree: it now states something false about which code comments on the task. Verify reported pass for DoD 1; review found a problem here.
Proposed fix: Restore the original send-back sentence ending '... data.source send-back) and comments on the task; human rounds ...'. Move the replaces and withdrawn rules to their own short paragraph, and add the missing full stop after 'lists every id)'.
🟡 The engine counts a refused replacement as an answer, so the listed problem stays open with no 'gave no verdict' log line · AC3 (who may replace, refusal keeps the rest)

Expected: When factory refuses a replacement, the listed problem it named stays open, and the log says the review gave it no verdict, as for any other unanswered listed problem.
Actual: engine.ts builds replaced from every replaces in the parsed report before checkStatementRows runs, and adds those refs to answered. When a replacement of a listed problem is refused (for example, a listed verify problem the review tried to replace), the problem stays open and is left out of the 'gave no verdict' line. The only log line is the refusal, which names the new row's title, not the open ref.
Comments: The engine test refuses only an unlisted ref ('s1'), which is never in given, so it cannot catch this. Verify reported pass for AC 3; review found a problem here.
Proposed fix: Compute answered from the threadVerdicts plus the replaces of the rows checkStatementRows kept, and log unanswered after the check. Add an engine test that replaces a listed verify-authored problem and expects both the refusal line and the 'gave no verdict' line.
Incomplete
🟡 The evidence page shows a replaced problem's newest version with no trace of the earlier versions · AC1 (replaced statement closed, page shows latest with earlier ones behind it)

Expected: Design, 'Changing a statement': 'The page shows the latest version and keeps the history behind it.' AC1 asks for the latest version with the earlier ones behind it.
Actual: For problems and choices, the page shows only the newest row. Nothing on it names the ids it replaced, and evidence-from-rows.test.ts 'carries only the newest version of a replaced review problem' asserts that the old title is absent. Only a replaced should gets a pointer (the 'Replaced by sN' coverage row), and that pointer runs forward only. The history exists only in the table and in statementHistory.
Comments: Verify marked AC1 as a pass on the 'closed' and 'shows latest' parts and did not test the 'history behind it' part. If the history is meant to live only in the TASK-122.16 inspector, the design should say so. Verify reported pass for AC 1; review found a problem here.
Proposed fix: Render a short 'replaces sA, sB' (or 'earlier: sA') after the statement id on a problem or decision whose row has replaces, and add a page test for it. Otherwise, record in run-statements.md Build decisions that the history view belongs to TASK-122.16 and the page shows only the latest.
🟡 In the round of the change, a should shown as not yet judged can still produce a red 'failed' problem from the verify report · AC7 (next-round rule, page shows new shoulds as not yet judged)

Expected: In the round of the change, the page shows the new should as not yet judged, and nothing judges it that round.
Actual: run-statements.md 'Left out' records that factoryRows derives problems from the verify report, so a verify fail on the new should still produces a red 'AC n failed' problem in the same round in which Coverage shows it as not yet judged. No test covers this case.
Comments: The agent recorded this in the design doc but did not raise it to the user as a scope cut. Under the working agreement about asking before changing requirements, narrowing AC7 is the user's call. Verify reported pass for AC 7; review found a problem here.
Proposed fix: Filter derived problems for shoulds whose effective status is 'not yet judged' or 'replaced' in that round, and add a page test. Otherwise, ask the user to accept the gap as a follow-up task.

---

author: factory
created: 2026-12-20T08:55:29Z

---

executor: factory
run: 93
merge refused: conflict
detail: merge conflict in: _memory/basicTruths/repoStructure.md, _memory/knowledgeBase/designs/run-statements.md, packages/core/src/engine/constants.ts, packages/core/src/engine/engine.ts, packages/core/src/engine/evidence-from-rows.ts, packages/core/src/engine/evidence-page.ts, packages/core/src/engine/review.ts, packages/core/src/engine/statements.test.ts, packages/core/src/engine/statements.ts, packages/core/src/engine/threads.test.ts
files:
- _memory/basicTruths/repoStructure.md
- _memory/knowledgeBase/designs/run-statements.md
- packages/core/src/engine/constants.ts
- packages/core/src/engine/engine.ts
- packages/core/src/engine/evidence-from-rows.ts
- packages/core/src/engine/evidence-page.ts
- packages/core/src/engine/review.ts
- packages/core/src/engine/statements.test.ts
- packages/core/src/engine/statements.ts
- packages/core/src/engine/threads.test.ts

---

author: factory
created: 2026-12-20T08:55:36Z

---

executor: factory
run: 93
sent back by: web
fix round: 5
comment: merge conflicts

---

author: factory
created: 2026-12-20T09:04:55Z

---

executor: factory
run: 93
blocked: verify
reason: budget limit reached (max budget)

---

author: factory
created: 2026-12-21T06:12:05Z

---

executor: factory
run: 93
resumed by: web
from step: verify

---

author: factory
created: 2026-12-21T07:00:03Z

---

executor: factory
run: 93
sent back by: web
fix round: 6
comment: 🟡 A valid finding is dropped entirely when its replaces list holds one bad id s54 · AC3 factory rejects a statement whose replaces is not allowed

Expected: A refused replacement does not lose the reviewer's finding.
Actual: checkStatementRows drops the whole row. If a red problem carries a mistaken or made-up id in replaces, including in round 1 where nothing is listed, the problem is not stored, it does not start a fix round, and the only record is a daemon log line.
Comments: This follows the wording of AC3 ('rejects a statement'), so it is a matter of policy. The risk is lost red findings. Verify reported pass for AC 3; review found a problem here.
Proposed fix: Choose between dropping the whole row (current) and storing the row without its bad replaces plus a factory note. At minimum, show refused statements on the evidence page instead of only in the log.
Wrong or missing
🟡 The review prompt tells the reviewer it can replace or withdraw only its own items, but the thread list does not say who wrote each item s51 · AC3 who may replace, AC4 review prompt tells the reviewer to replace

Expected: A reviewer that is told to replace only its own problems and choices can tell from the prompt which listed items are its own.
Actual: threadsFor(..., "review") leaves out verify's and factory's problems but still lists verify's choices. threadLinesWith prints (choice, round N, severity) with no author. A reviewer that rewords or splits a verify choice, which the prompt invites, has that row refused and dropped, and the finding then shows up only in a daemon log line (engine test 'leaves a listed choice open ... when its replacement of another role's choice is refused').
Comments: Verify's report does not mention this. The tests show the refusal works but not that the reviewer can avoid triggering it. Verify reported pass for AC 3, AC 4; review found a problem here.
Proposed fix: In the review prompt, mark each listed item as written by you or by another step (for example 'yours' or 'from verify'), or leave other roles' choices out of the review's list. Add a prompt test that checks the marker.
🟢 A replaced or withdrawn should's coverage row uses a green dot s55 · AC7 next-round rule page display

Expected: A neutral marker for a should that nobody judged this round.
Actual: buildCoverage sets dot: DECISION_DOT.green for 'replaced' and 'withdrawn' rows, which reads as a pass next to the real results.
Comments: Verify reported pass for AC 7; review found a problem here.
Proposed fix: Use a neutral or grey dot, or no dot, for replaced and withdrawn rows.
Incomplete
🟡 The page shows only the ids a problem replaces, not the earlier versions behind it s53 · AC1 page shows the latest version with the earlier ones behind it

Expected: AC1 and the design ('The page shows the latest version and keeps the history behind it') call for the earlier versions to be reachable on the page, for example in a collapsed block.
Actual: replacesToken adds '(replaces sN)' after the title. The replaced problem's text, severity and verdicts do not appear on the page, and the build notes point to the future inspector (TASK-122.16) for the history.
Comments: Verify passed AC1 on the strength of the '(replaces sN)' token. That meets the wording 'latest version' but only partly meets 'with the earlier ones behind it'. Verify reported pass for AC 1; review found a problem here.
Proposed fix: Render the replaced versions under the newest one in a collapsed details block (title, severity, round). Otherwise the operator should confirm that ids alone are enough until TASK-122.16 and record that in the design.

---

author: factory
created: 2026-12-21T08:02:13Z

---

executor: factory
run: 93
merged: 0e011c452aaff496a071d85627c7eef70bcef823
branch: feature/TASK-122
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 93 (branch factory/TASK-122.7-r1) into feature/TASK-122 as commit 0e011c452aaff496a071d85627c7eef70bcef823.

Round 1:
Changed: Statements can now be replaced and withdrawn, in core only (committed on the branch).

- **Constants:** `withdrawn` thread status, the verdict statuses `replaced`, `withdrawn` and `not yet judged`, and the refusal reasons.
- **New `engine/replacements.ts`:**
  - `replacementIndex`, `latestRefs`, `earliestRefs`, `resolveAbout` and `isClosedByChange`.
  - `statementHistory` returns, for each should, problem and choice: effective refs, predecessor refs, original refs, change kind, change round and effective round. It is exported from core for TASK-122.16.
- **`statements.ts`:**
  - `checkStatementRows` and `checkWithdrawals` apply the author rules.
  - `reviewVerdictRows` checks withdrawals.
  - `reviewRows` copies `replaces`.
  - `shouldRefsOf` skips replaced or withdrawn shoulds.
- **`review.ts`:** problems and decisions take an optional `replaces`, `withdrawn` is a thread status, and the instructions tell the reviewer to replace, split or merge.
- **`threads.ts`:** `openThreads` closes replaced and withdrawn threads. A withdrawn thread stays closed after a later "not addressed". `about` resolves to the live statements.
- **`engine.ts`:** a refused row is dropped whole, the rest of the step is stored, and the refusal is logged. A replaced ref counts as answered.
- **`effective-status.ts`:** next-round rule. In the change round the old should reads replaced or withdrawn and the new one reads `not yet judged`. A round later the old one is gone.
- **Page:** a coverage row for a replaced or withdrawn should, via `shouldChanges` on the page input.
- **Docs:** `run-statements.md` (status line, tick for 6.1, Build decisions section with rejected alternatives and open points), `systemArchitecture.md` and `repoStructure.md`.

Departures from the plan:
- `replaces` is `.optional()`, not `.default([])`. The default made every existing review fixture need the field. Old reports still parse either way.
- Verdicts that reply to a replaced should (as in the run 37 fixture) show the status `replaced` on their existing coverage row, with no extra row.
- Factory's derived problems come from the verify report, so a verify `fail` on a `not yet judged` should still derives a problem in that round. This is noted in the design as left out.
Verified: - **Typecheck:** `pnpm -r typecheck` exits 0.
- **Narrow tests:** 7 test files, covering replacements, statements, threads, effective status, page, review and engine. 476 of 477 passed. The one failure was a 5 s timeout in the unrelated "credential source warning" test, which hit a git worktree error during cleanup under load.
- **First full run:** 4 failures, all 5 s timeouts on git-setup tests in `concurrency`, `engine` (2) and `resume`. One of the `engine` ones is a neighbour of my new test. I did not treat them as unrelated on assertion alone. Rerunning those three files with `--testTimeout=30000` passed.
- **Second full run, default timeouts, exit 0.**
  - web: 398 passed.
  - core: 1278 passed, 3 skipped (1281).
  - daemon: 271 passed.
- **New tests:**
  - Replace, split and merge.
  - Refusals: another role, a should by a non-operator, mixed kinds, unknown or unlisted ref, a verdict carrying `replaces`, and a reply naming its own target.
  - Withdrawal by the author, by the operator, and refused for another role.
  - A withdrawn thread stays closed.
  - `about` resolution through a chain and a split.
  - The next-round rule, and Approve not ticking replaced, withdrawn or not-yet-judged shoulds.
  - The page in the change round and a round later.
  - An engine test where one refused replacement keeps the other statements, logs the refusal, and the next prompt lists only the replacement.
  - `statementHistory` in both directions, an earlier-round view, and an empty run.
- **Not run:** lint (the repo has no lint script) and the live scratch-factoryd check. The task said to leave live demos to the verify step.
Left: - The live check from the verification plan (scratch factoryd, `plain` seed task through review, send-back, screenshot, `statements` table dump) is for the verify step.
- No operator input or API exists for replacing or withdrawing yet. The operator path is the pure checks, tested with operator-authored rows, and the page input is TASK-122.11 and later.
- The statements inspector UI check belongs to TASK-122.16. This task only exposes and tests `statementHistory`.
- Open point in the design: for an operator send-back, the new round's statements and verify's verdicts share a round, so "counts from the next round" means the round after the one the statement was written in.

Round 2:
Changed: Added `packages/core/vitest.config.ts`, which sets the test and hook timeout to 30 s (vitest's default is 5 s). No test was changed, skipped or deleted, and no source code changed this round. Committed.
Verified: The failing list was 5 s timeouts only. The tests that timed out change from run to run and sit in files my change did not touch (git sync, guard, verify-guard, backlog adapter, engine, concurrency, resume). They spawn real git or the backlog CLI. The machine load average was 8 to 12 during the run. My own earlier run had a different 4-test set time out, and those tests passed when rerun with a longer timeout. With the config, `pnpm -r test` exits 0: web 398 passed, core 1278 passed with 3 skipped, daemon 271 passed. `pnpm -r typecheck` exits 0. I did not measure whether my change slows any test; I only saw that the failing set varies with load.
Left: If the verify machine is still heavily loaded, a test could still exceed 30 s. I would then look at the engine suite's runtime, about 140 to 175 s for `engine.test.ts` in loaded runs.

Round 3:
Changed: Resolved all 10 merge conflicts from merging `feature/TASK-122` and committed the merge (d4227df).
- `engine.ts`, `statements.ts`, `statements.test.ts` imports: kept both sides, my replacement checks plus the branch's plan-step should functions.
- `evidence-page.ts`, `evidence.ts`, `evidence-from-rows.ts`: kept both `shouldChanges` and `plannedMethods`.
- `evidence-from-rows.test.ts`, `statements.test.ts`: kept both test blocks, each closed on its own.
- `vitest.config.ts`: took the branch's version (60 s test timeout), which replaces my 30 s one.
- `run-statements.md`: status line now lists steps 1, 2 and 5 and subtask 6.1 as built, and both "Build decisions" sections are kept.
- `systemArchitecture.md`: took the branch's paragraph and re-added my note about replaced, withdrawn and not-yet-judged shoulds.
Verified: - No conflict markers remain in `_memory` or `packages/*/src`.
- `pnpm -r build && pnpm -r typecheck && pnpm -r test` exits 0: web 401 passed, core 1296 passed (3 skipped), daemon 272 passed.
- The first attempt failed in the daemon typecheck. The daemon reads core's built `dist`, which was stale after the merge and lacked the new plan `scenarios` fields. Rebuilding core first fixed it. No source change was needed.

Round 4:
Changed: All four review points are fixed and committed.
- **Architecture doc:** line 84 once more ends "... `send-back`) and comments on the task". The replaces and withdrawn rules are in their own paragraph, and the full stop after "lists every id)" is back.
- **Refused replacement:** `recordReviewStatements` now builds the answered set only from stored verdicts and stored replacing rows, after the checks run. A refused replacement leaves the listed thread open, and the "gave no verdict for ..." line names it.
- **History on the page (AC1):** a problem or choice that replaces earlier ones now shows "(replaces `sA`, `sB`)" after its ids, including when carried to later rounds. I chose to render it rather than leave it to the inspector.
- **Nothing judges a should in its change round (AC7):** `factoryRows` takes the refs of shoulds the round shows as replaced, withdrawn or not yet judged (new `unjudgedShoulds` helper in the engine) and derives no problem about them. This removes the gap I had recorded under "Left out", so I deleted that bullet from `run-statements.md` and added bullets for the page history, the unjudged rule and the refused-replacement log.
Verified: `pnpm -r build && pnpm -r typecheck && pnpm -r test` exits 0: web 401, core 1298 passed (3 skipped), daemon 272.

New tests:
- An engine test where the review tries to replace another role's listed choice. It expects the refusal line and the "gave no verdict" line naming the choice, and that nothing was stored.
- A `factoryRows` test that derives no "DoD 1 failed" problem when DoD 1's should is in the unjudged set, and keeps the other problems.
- An assertion in the page test that the replacing problem shows "(replaces `sN`)".

I did not add an engine-level test for `unjudgedShoulds` itself; the filter is unit-tested in `factoryRows`.

Round 5:
Changed: Merged the moved `feature/TASK-122` branch (it now includes TASK-122.4, fix rounds that take statement lists) into the task branch and resolved the 10 conflicts. The merge is committed (f1a5bab).
- **Resolutions:**
  - Imports in `engine.ts`, `statements.ts` and `statements.test.ts` are combined.
  - `constants.ts` keeps the branch's `addressed`, `declined` and `FIX_THREAD_STATUSES`, with `withdrawn` added to `THREAD_STATUS` and `REVIEW_THREAD_STATUSES`.
  - `evidence-page.ts`, `evidence-from-rows.ts` and `statements.ts` keep both `next` and `replaces`.
  - In `review.ts`, the branch's wording (the `next` instruction, no `blocking` sentence) now also carries my replace, split, merge and withdrawn instructions.
  - Test blocks in `statements.test.ts` and `threads.test.ts` are kept from both sides.
  - In `run-statements.md` the status line lists steps 1, 2, 3 and 5 and subtask 6.1 as built.
  - `repoStructure.md` takes the branch's text with the `engine/replacements.ts` entry kept.
- **Two tests changed:**
  - `review.test.ts` asserted the prompt says "`blocking` stays true ...", a sentence the branch removed when the review stopped returning `blocking`. I dropped that one assertion.
  - The engine replacement test's "gave no verdict" check now matches only "the review of run N gave no verdict ...". The merged branch adds a similar log line from the fix agent, which names the replaced problem in the fix round and is correct.
- The reviewer's comment was only "merge conflicts"; I read it as asking for this merge, with no other change requested.
Verified: `pnpm -r build && pnpm -r typecheck && pnpm -r test` exits 0 after the merge: web 401, core 1332 passed (3 skipped), daemon 272. The first run after the merge had exactly the two failures above, fixed before the passing run. No conflict markers remain. No vitest processes are left running.

Round 6:
Changed: Three of the reviewer's points are fixed and committed; I declined the fourth (s54, about dropped rows).
- **Authorship marks (s51):** the review prompt now marks each listed problem or choice `yours` or `from <step>`. The replace instruction says a replacement of an item marked `from <step>` is refused and lost.
- **Earlier versions (s53):** a problem or choice that replaces earlier ones now has a collapsed "Earlier versions" block under it. The block lists each earlier version's id, round, severity and title, following the chain back. The "(replaces sN)" token stays.
- **Neutral dot (s55):** replaced and withdrawn should rows on the coverage table use a white dot instead of green.
- **Design doc:** the page-history bullet in `run-statements.md` describes all of this and records that a refused row is still dropped whole.
Verified: `pnpm -r build && pnpm -r typecheck && pnpm -r test` exits 0 on the second run. The first run had one failure: an existing engine test expected the review prompt line without "yours". I updated that expectation for the review prompt only, since the new mark is the intended change.

New tests:
- A review prompt test for the `yours` and `from verify` marks.
- A page test for the Earlier versions block.
- A page test for the white dot on a replaced should.

No vitest processes are left running.
Left: - **s54** needs the operator's decision. A row with one bad `replaces` id is still dropped whole and logged only in the daemon log. The alternative is to store the finding without the bad `replaces` and add a factory note, which departs from AC3's "rejects a statement". Nothing shows refused rows on the evidence page.
- **s52, s60 and s61 (live scratch run):** left to the verify step. The task says live demos belong there.
- **s59 (AC 9):** TASK-122.16 owns the inspector UI, so AC 9 stays limited to the data layer.

Review: nothing blocked merging. The round 5 fixes are in: the review prompt marks author ownership (s51), the page has an Earlier versions block (s53), replaced shoulds get a neutral dot (s55), and verify ran the live round 2 check (s52). The only new item is green: the web app leaves the Earlier versions block outside the problem block, and nothing checks how it renders. s54 (a whole row is dropped for one bad replaces id) still waits on the operator's decision.
<!-- SECTION:FINAL_SUMMARY:END -->
