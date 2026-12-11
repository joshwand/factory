---
id: TASK-85
title: A failing verify test rerun should start an automatic fix round
status: Done
assignee:
  - '@factory'
created_date: '2026-12-09T20:39:18Z'
updated_date: '2026-12-11T05:27:02Z'
labels:
  - engine
  - verify
dependencies: []
references:
  - _memory/knowledgeBase/designs/factory-design.md
  - packages/core/src/engine/fix.ts
ordinal: 85000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
When the verify step reruns the test suite and it fails, factory blocks the run and waits for a human (factory-design.md, verify; recorded as a user decision on 2026-12-01). The user has changed that decision: a failed test rerun should go back to the implementer with the failure to fix, the same way a blocking review does, instead of stopping the run. Run TASK-82.3-r1 sat blocked on a `pnpm -r test` exit code 1 that an agent could have acted on. Other verify blocks (the worktree changed during verify, no documented way to drive the app) stay blocks. TASK-82.2 reruns failing tests on base, which tells a failure the branch caused apart from one already on base.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 When the verify test rerun exits non-zero, the engine starts a fix round with a new fix source `verify` instead of blocking the run; the round runs fix, sync, verify, review and evidence
- [x] #2 The fix text gives the test command, its exit code, the failing test names and the relevant output excerpt, and the path of the full saved log in the run folder
- [x] #3 Verify rounds count toward `review.maxFixRounds` together with review rounds; once no automatic rounds remain, a failing rerun blocks the run as it does today, and the block reason says the tests still fail after N fix rounds
- [x] #4 Worktree-changed and missing-guidance verify blocks still block the run and start no fix round
- [x] #5 The fix round summary goes to the task notes like other fix rounds, and the run page shows the round as started by a failed verify
- [x] #6 Tests in packages/core cover the fix round start, the round cap, the block after the last round and the blocks that do not start a round
- [x] #7 factory-design.md (verify, fix and Rounds sections) and systemArchitecture.md describe the new behavior and record that it replaces the 2026-12-01 decision
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 69 verification plan

### Implementation plan

### Design in short

Today `recordVerifyOutcome` (packages/core/src/engine/engine.ts, ~line 1663) throws `BlockRun` for every test-rerun problem, including a non-zero exit code (`VERIFY_BLOCK.testRunFailed`). The change: a non-zero exit code on its own no longer throws. After the verify step finishes cleanly, a new method starts a fix round with source `verify`, using the same restart-safe pattern as `startAutomaticFixRound` after review (recompute from stored state, so a restart between verify and the round start repeats the decision without repeating a round).

### Steps, in order

1. **constants.ts**
   - Add `verify: "verify"` to `FIX_SOURCE`, and update its doc comment.
   - Add a `VERIFY_BLOCK.testsStillFail(command, exitCode, rounds)` reason that says the tests still fail after N fix rounds. With `maxFixRounds` 0 it should say automatic fix rounds are turned off.
   - Add constants for the excerpt cap (max characters or lines of the log tail put in the fix text) and for how many failing test names are listed. No magic values at call sites.

2. **verify-report.ts and the verify prompt (prompt.ts ~line 187)**
   - Extend `testRun` with two optional fields: `failingTests: string[]` (names of failing tests) and `excerpt: string` (the relevant output lines).
   - Update `buildVerifyPrompt` so the agent fills them when the exit code is not 0.
   - Keep both optional. Stored reports from before this change must still parse (`storedVerifyReportSchema` shares the builder).
   - Do not pattern-match test runner output in factory. The agent reports the names. If it gave none, the fix text uses the tail of the saved log, capped by the constant, and says no test names were reported.

3. **engine.ts, `recordVerifyOutcome`**
   - Keep every other problem a block: command mismatch, missing `testRun`, bad or stale transcript, and the report not valid.
   - When the exit code is non-zero and no other problem exists, return without throwing, so the verify step ends `done` with the report saved.
   - When the exit code is non-zero and another problem exists, still block, with both reasons in the message as now.

4. **engine.ts, new `startVerifyFixRound(runId, ctx)` called from `runRound`**
   - Make the verify stage `async () => { const r = await this.verify(...); if (r === false) return false; this.startVerifyFixRound(...) }`.
   - The method returns early unless the round's latest verify step is done, has a `testRun` with a non-zero exit code and the configured command, and the round has no review or evidence step yet.
   - If `automaticFixRounds(run) >= maxFixRounds`, throw `BlockRun(VERIFY_BLOCK.testsStillFail(...))`. This is the block "as today", and the evidence step does not run.
   - Otherwise build the fix text and call `startRound(runId, STEP_ROLE.fix, { text, source: FIX_SOURCE.verify })`.
   - Worktree-changed and missing-guidance blocks throw inside `verify()` before this point, so they start no round (AC4).
   - Check where the missing-guidance block (no documented way to drive the app) is raised, and confirm it throws before the test check. If it is raised elsewhere, route it the same way.

5. **Fix text builder** (a pure function in fix.ts or a new small file, so it can be unit tested)
   - Contents: the test command, the exit code, the failing test names, the output excerpt, and the absolute path of the full saved log. The path is `evidenceOutputDir(factoryHome, runId, round)` joined with `testRun.transcript`.
   - Read the excerpt from the report. Fall back to the log tail, read with a size cap.

6. **`automaticFixRounds`**
   - Count `fix.source` of `review` or `verify` (not `conflict` or `human`). Update its doc comment.
   - `startAutomaticFixRound` after review keeps working with the shared count, so verify and review rounds share `review.maxFixRounds`.

7. **fix.ts**
   - Add `FIX_SOURCE.verify` entries to `SOURCE_HEADING` (for example "## Failing test rerun to fix"), `SOURCE_INSTRUCTION` (rerun the command, fix the cause, do not weaken or delete tests, commit) and `SOURCE_LABEL` ("failed verify"). The type is a `Record<FixSource, ...>`, so the compiler flags any missed spot.
   - The notes heading then reads `Fix round N (failed verify), session ...` through the existing `formatFixNotes` and `recordFixOutcome` (AC5 notes part).

8. **Run page (AC5, web part)**
   - The step table shows only the role today and not the round source.
   - In packages/daemon/src/http/api-routes.ts (~line 528), add `fixSource` to each fix step's record. Read it from the `run.roundStarted` event for that step's round.
   - Add `fixSource?: string | null` to `StepRecord` in packages/web/src/lib/types.ts.
   - In `StepTimeline` (TaskParts.tsx), show a label next to the role, for example "fix (failed verify)", with labels for review, human comment and merge conflict too.
   - Keep the change small and add a component test.

9. **Tests in packages/core** (engine.test.ts, near the verify tests at ~line 2340, plus fix.test.ts)
   - Round start (AC1): `exitCode: 1` with a valid transcript, `maxFixRounds` 1. Assert the round-start event has source `verify`, the steps run fix, sync, verify, review, evidence, and the run reaches `awaiting-human`.
   - Fix text (AC2): the fix prompt contains the command, the exit code, the failing test names, the excerpt and the log path. Also test the fallback to the log tail when no names are given.
   - Cap (AC3): `maxFixRounds` 2. A verify failure in rounds 1 and 2 starts rounds, and the third fails and blocks. Also test the shared cap: one review round plus one verify round with `maxFixRounds` 2 leaves none, and a later verify failure blocks.
   - Block reason (AC3): it contains "tests still fail after N fix rounds". Cover `maxFixRounds` 0 and a conflict round that does not count.
   - Blocks that start no round (AC4): worktree changed during verify with a failing rerun, and a missing-guidance block. Assert the run is blocked and the step list has no fix step.
   - Notes: the task notes contain "Fix round 2 (failed verify)".
   - Restart: a restart after the verify step finished, before the round started, starts the round once.
   - Update the existing `exited with code 1` table row (~line 2357). It must now start a round and no longer block, so move it out of the blocking table.
   - Keep the exit-code-plus-bad-transcript case (~line 2376) as a block.

10. **Docs (AC7 and definition of done items 1 and 2)**
    - factory-design.md, in the verify bullet (~line 351-355), the fix bullet (~line 373-390) and Rounds (~line 391).
      - Verify: a failing test rerun starts a fix round with source `verify`. The other verify blocks stay blocks.
      - Fix: add the shared cap and the verify source.
      - Rounds: list the verify source.
      - Record that this replaces the 2026-12-01 decision, as a user decision dated 2026-12-10.
    - Also fix the sync bullet (~line 327) that says "only source `review` counts".
    - _memory/basicTruths/systemArchitecture.md: update the Fix loop paragraph (~line 241-249), and the lines at ~56 and ~85 that say only `source: "review"` rounds count.
    - repoStructure.md: only if a new file is added. Otherwise note in the task that no update was needed.

11. **Verification run**
    - Run the narrow tests first: `pnpm --filter @factory/core test engine fix verify-report` (check the real package name).
    - Then `pnpm -r build`, `pnpm -r test` once at the end, and paste the summary line in the task notes.
    - Prefix shell commands with `export PATH="$HOME/.asdf/shims:$PATH"`.

### Verification plan

### Automated checks

- **AC1 (round starts on a failing rerun):** run the new engine test and the existing verify tests. The evidence is the vitest output showing the round-start event with source `verify` and the step order fix, sync, verify, review, evidence in round 2.
- **AC2 (fix text contents):** the fix prompt test asserts the command, exit code, failing test names, excerpt and the full-log path. A second case covers the log-tail fallback when the agent gives no names or excerpt.
- **AC3 (shared cap, then block):**
  - Run the cap tests with `maxFixRounds` 0, 1 and 2, plus the mixed review-and-verify case.
  - Assert the block reason contains "tests still fail after N fix rounds".
  - Assert a conflict round does not count.
- **AC4 (blocks that start no round):** worktree changed during verify, and missing guidance. Both end with the run blocked, the reason unchanged and no fix step in the step list. Also cover the failing exit plus a bad transcript, and the failing exit plus a changed worktree, which must still block.
- **AC5 (notes and run page):**
  - A core test checks the notes heading "Fix round 2 (failed verify)".
  - A web component test checks `StepTimeline` shows the failed-verify label.
  - A daemon route test checks `fixSource` appears on the fix step.
- **AC6:** AC6 is satisfied when the tests above exist in packages/core and pass. List them by name in the evidence.
- **AC7 and definition of done items 1 and 2:**
  - Read the diffs of factory-design.md and systemArchitecture.md and grep for the remaining "only source `review`" and "stops the run there (user, 2026-12-01)" wording.
  - Confirm the 2026-12-01 decision is recorded as replaced.
  - Confirm that repoStructure.md was updated or the task notes say why not.
- **Definition of done item 3:** run the narrow tests (engine, fix, verify-report, web TaskParts, the daemon route) and then `pnpm -r test` once. Paste the summary line.
- **Edge cases covered:**
  - `maxFixRounds` 0.
  - A restart between a finished verify and the round start.
  - An old stored report with no `failingTests` or `excerpt`.
  - A missing or oversized log.
  - A round-2 verify that passes and goes on to evidence.

### Check in the running app

I will use the verify-factory skill (.claude/skills/verify-factory, SKILL.md), which launches a scratch factoryd on its own port and home.

**Setup**
- Seed the scratch project's factory.yml with `verify.tests` set to a command that fails the first time and passes after the fix. For example, a script that checks for a marker file the fix must create. Use `review.maxFixRounds: 2`.
- Add one agent task in Up Next assigned to `@factory`, like `seed-agent-task.sh plain`. Its description tells the agent the test script fails until a file `fixed.txt` exists. The sensitive part is that implement must not create it. Word the task so the implementer follows only the literal change asked for, and check that the verify step reports exit 1.
- Run `$S/launch.sh` and `$S/doctor.sh`, then approve the plan (`factory approve <run-id>` with the scratch home).

**What to observe**
- The run enters a fix round with a failing verify instead of blocking.
- The task page (`$S/drive.py snap /p/vf-demo/t/TASK-N`, with `--focus` on the Steps region) shows the fix step labelled as started by a failed verify.
- The API response for `/api/runs/<id>` (`drive.py api`) shows `fixSource: "verify"`.
- Read the task notes file for "Fix round 2 (failed verify)".
- Read `sqlite3 -readonly <home>/state.db` for the `run.roundStarted` event payload and the fix text.

**Cost**
- Expected cost is about $0.6 to $1.0: plan, implement, verify, fix and verify again, plus review, all on Haiku under the scratch `perRunUsd` cap of $0.5.
- The cap could block the run before the second verify. If so, raise `perRunUsd` to 1.0 in the scratch config for this check only. The cost stays within the $2 allowance. This is the only live check planned, so the total is within the allowance.

**If the agent will not cooperate**
- Haiku's behavior is not deterministic. If it does not produce a failing rerun, say so in the evidence.
- Do not fake the state by editing the store or task files. Retry with a clearer task, within the allowance, and name which entry point was exercised.

**Teardown and evidence**
- Run `$S/cleanup.sh`, then confirm the port is free and the user's factoryd on 4747 is untouched.
- Copy the screenshots, ARIA snapshot, API JSON and the notes excerpt into the task's evidence folder.

### Nearby features to re-check

- The review-driven fix loop (the existing `stops after review.maxFixRounds`, `starts no fix step when maxFixRounds is 0` and interrupted-round tests).
- Conflict rounds that run with `maxFixRounds` 0.
- Human send-back with `maxFixRounds` 0.
- The evidence bundle's "Test rerun" section, and the evidence text for a run whose last round has a passing rerun.
- The existing verify blocks (dev server, no report, transcript problems).

<!-- factory:end run 69 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session d2da90cd-8217-44eb-bc73-6c587f769fbf:
Changed: A non-zero verify test rerun now starts a fix round with source `verify` instead of blocking the run. The round runs fix, sync, verify, review and evidence.
- **Engine:** `recordVerifyOutcome` no longer throws on a bare non-zero exit code. A new `startVerifyFixRound` runs after verify, uses the same restart-safe pattern as the review fix round, and counts `review` and `verify` rounds together against `review.maxFixRounds`. When no rounds remain (or the cap is 0), the run blocks with "the tests still fail after N fix rounds", or "automatic fix rounds are turned off" for 0.
- **Blocks that stay blocks:** a failing rerun combined with another problem (bad or missing transcript, changed worktree) still blocks and lists every reason. The dev-server-did-not-start block throws inside `verify()` before the round starts, so it starts no round either.
- **Fix text:** it gives the command, exit code, failing test names and excerpt, and the full log path. When the agent reports no excerpt it uses the log tail, read with a byte cap (`readLogTail`), and says no test names were reported. `testRun.failingTests` and `testRun.excerpt` are optional, and the verify prompt now asks for them. Factory does not parse runner output.
- **Notes and run page:** the notes heading reads "Fix round N (failed verify)". The run detail API adds `fixSource` to each step. `StepTimeline` shows "fix (failed verify)".
- **Constants:** `FIX_SOURCE.verify`, `VERIFY_BLOCK.testsStillFail`, `VERIFY_FIX_MAX_TEST_NAMES` and `VERIFY_FIX_EXCERPT_MAX_CHARS`.
- **Docs:** `factory-design.md` (verify, fix, Rounds, sync) and `systemArchitecture.md` describe the new behavior and record that it replaces the 2026-12-01 decision, dated 2026-12-10 as a user decision. `repoStructure.md` got a one-line update for the new daemon test file.
- **Tests:** I updated one existing test row and one assertion in `prompt.test.ts`. The prompt test had checked the old "blocks when exit code is not 0" wording.
- Committed as c3b758b on the current branch.
Verified: - `pnpm -r build` and `pnpm -r typecheck` pass.
- `pnpm -r test` passes: web 328 passed, core 864 passed (3 skipped), daemon 268 passed.
- New engine tests in the "a failing verify test rerun" block of `engine.test.ts` cover:
  - round start with source `verify` and the step order fix, sync, verify, review, evidence;
  - fix prompt contents;
  - log-tail fallback;
  - notes heading;
  - cap of 2 then block, cap 0, and the shared review-plus-verify cap;
  - a conflict round not counting;
  - a changed worktree with a failing rerun, a dev server that fails to start, and a failing rerun with a missing transcript, each blocking with no fix step;
  - a restart between the finished verify and the round start, which starts the round once;
  - an old stored report with no new fields.
- New unit tests in `fix.test.ts` cover the fix text, the caps on names and excerpt, the heading and prompt label, and `readLogTail`.
- A daemon route test (`fix-source.test.ts`) checks `fixSource` on fix steps. A web test checks the `StepTimeline` label.
- A missing-guidance block has no code path: the verify prompt tells the agent to do its best and the engine does not block on it. So AC4's "missing-guidance block" has nothing to test beyond the dev-server block, which I covered.
- Not run: the live check with a scratch factoryd through the verify-factory skill. The task brief says to leave that to the verify step.
Left: The live check against a scratch factoryd, planned in the verification plan, is not done. The verify step should run it with the verify-factory skill: a test script that fails until `fixed.txt` exists, `maxFixRounds` 2, then read the notes, the run page and the `/api/runs/<id>` `fixSource` field.
Evidence: /Users/josh/.factory/runs/69/evidence/build.log: `pnpm -r build` output, all three packages built.
/Users/josh/.factory/runs/69/evidence/typecheck.log: `pnpm -r typecheck` output, core, daemon and web clean.
/Users/josh/.factory/runs/69/evidence/full-test.log: full `pnpm -r test` output with summary lines for web, core and daemon, all passing.

Review of run 69 by opus: blocks merging
The failing-rerun fix round works and covers acceptance criteria 1, 2, 5, 6 and 7 with tests. There is a regression: the verify step now ends done before the "tests still fail after N fix rounds" block, so resuming that blocked run skips verify and reblocks at once. Also, the new fixSourcesByRound function in api-routes.ts sits under WEB_ACTOR's doc comment, so WEB_ACTOR has lost it; and "missing guidance" is not an actual verify block in the code, so acceptance criterion 4 is only partly shown.

Fix round 2 (review), session d2da90cd-8217-44eb-bc73-6c587f769fbf:
Changed: - **Blocking finding, resume after the cap block:** when `startVerifyFixRound` hits the cap, it now marks the finished verify step `failed`, with the block reason as its error, before it throws the block. Resuming the run then reruns verify, as it did before this task, so the operator can resume after fixing the tests by hand. This is the second of the reviewer's two suggested fixes.
- **Doc comment in `api-routes.ts`:** I moved `fixSourcesByRound` above the "Recorded as the actor of an abort, retry or approve" comment, so `WEB_ACTOR` has its doc comment back.
- **Event order:** `fixSourcesByRound` now keeps the first event it sees for a round. `listEvents` returns newest first, which I confirmed in the store, so the newest start event wins.
- **Tests:** two new resume tests (below), and `prompt.test.ts` now checks that the verify prompt asks for `testRun.failingTests` and `testRun.excerpt`.
- **Not changed:**
  - VF9 (the conflict-round test) and VF13 (the restart test) are as they were.
  - A feature merge run with a failing rerun has no new test; the fix step already starts a fresh session on such runs, as existing tests show.
  - The note that "missing guidance" is not a block anywhere in the code is in the round 1 summary; the task notes are Factory's to write.
  - `maxFixRounds: 0` still says "automatic fix rounds are turned off" rather than "tests still fail after N fix rounds"; I think that wording is the clearer one for 0.
- Committed as b224933.
Verified: - Two new engine tests in the "a failing verify test rerun" block of `engine.test.ts` cover the resume:
  - With `maxFixRounds` 0, the first verify fails and the run blocks with its verify step `failed`. After `resumeRun`, verify reruns and passes, the run reaches `awaiting-human`, and the verify steps are `failed` then `done` with one evidence step.
  - When the tests still fail after the resume, the run blocks again with "turned off", having run verify twice.
- `pnpm -r typecheck` and `pnpm -r build` pass.
- `pnpm -r test` passes: web 328, core 866 passed with 3 skipped, daemon 268.
- I did not rerun the live check with a scratch factoryd.
Left: 
Evidence: /Users/josh/.factory/runs/69/evidence/round-2/core-verify-fix-round-tests.log: the 16 "failing verify test rerun" tests pass, including the two new resume tests.
/Users/josh/.factory/runs/69/evidence/round-2/core-engine-tests.log: the first run of the engine, prompt, fix and resume test files. It shows the one failure from a wrong helper call in my new test; I fixed it and the tests pass in the file above and in the full run.
/Users/josh/.factory/runs/69/evidence/round-2/typecheck.log: `pnpm -r typecheck` output, clean.
/Users/josh/.factory/runs/69/evidence/round-2/build.log: `pnpm -r build` output.
/Users/josh/.factory/runs/69/evidence/round-2/full-test.log: full `pnpm -r test` output, all passing.

Review of run 69 by opus: nothing blocks merging
The round-1 blocking finding is fixed: when a run blocks because the tests still fail after the last automatic round, the verify step now ends failed, so resuming the run reruns verify (tests VF6B and VF6C). The misplaced WEB_ACTOR doc comment is also fixed. All acceptance criteria are met. The remaining items are minor: a weak conflict-cap test (VF9), the cap block untested in a live run, and an unlikely crash window between marking the step failed and blocking the run.

Evidence for run 69: 10 pass, 4 fail
Failing: AC 7, DoD 1, DoD 2, check 4
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-85?run=69

Fix round 3 (human comment), session d2da90cd-8217-44eb-bc73-6c587f769fbf:
Changed: - **Merge conflicts:** I merged `main` into `factory/TASK-85-r1`; main had moved because TASK-82 landed. There were conflicts in `constants.ts`, `engine.ts`, `engine.test.ts`, `prompt.ts`, `prompt.test.ts`, `verify-report.ts` and `repoStructure.md`. All are resolved and committed as 6082fd4.
- **TASK-82.2 overlap, one design decision:**
  - Main now makes the verify rerun list its failures in `testRun.failures` and reruns them on the base commit through a `base-tests` step. Main blocked on failures not shown to fail on base.
  - I merged the two so that a failure not shown failing on base now starts the `verify` fix round, and the run blocks only when no automatic round remains.
  - `startVerifyFixRound` reads the latest `base-tests` comparison and puts only the new failures in the fix text. A rerun whose failures all already fail on base starts no round and does not block, as on main.
  - This departs from the approved plan, which had the agent report `failingTests` and `excerpt`. I did not stop to ask; I took this reading of the merge because main's `failures` field already says which tests failed. If you want it handled differently, say so.
- **Report fields:** I dropped my `testRun.failingTests` and kept `testRun.excerpt` as optional. The verify prompt now asks for `failures` (main's wording, with the base-commit sentence changed) and `excerpt`.
- **Block reason:** `VERIFY_BLOCK.testsStillFail` now also lists the failures not shown to fail on base, so the reason still names them.
- **Tests:**
  - My engine tests now use `failures`, the base comparison and main's required report fields (`driveGuidance`, `walkthrough`, `decisions`).
  - Three new tests: all failures already failing on base starts no round; mixed failures list only the new one; a missing-guidance report blocks with no round.
  - A stored-report test now includes main's required fields.
  - Main's tests for blocking on new failures now run with `maxFixRounds: 0`, where blocking is still the behavior.
  - Round and step-order expectations include the `base-tests` step.
- **Docs:** `factory-design.md` and `systemArchitecture.md` are updated for the merged behavior, including that "no documented way to drive the app" is now a real block on main.
Verified: - Ran `pnpm -r typecheck`, `pnpm -r build` and `pnpm -r test` through `save_check`; each exited 0.
- Full test run, from the saved log:
  - web: 26 files passed
  - core: 45 files passed, 1 skipped
  - daemon: 27 files passed
- The three `save_check` logs are under `round-3/round-3/` because the tool nests the folder name I gave it inside the evidence folder.
- After the merge I ran the verify-related engine tests on their own: 102 passed.
- No conflict markers remain in the tree.
- Not run: the live check against a scratch factoryd.
Left: 
Evidence: /Users/josh/.factory/runs/69/evidence/round-3/round-3/typecheck.log: `pnpm -r typecheck` with the command first and exit code 0 last.
/Users/josh/.factory/runs/69/evidence/round-3/round-3/build.log: `pnpm -r build`, exit code 0.
/Users/josh/.factory/runs/69/evidence/round-3/round-3/full-test.log: full `pnpm -r test` after the merge, exit code 0, with per-package test file counts.

Review of run 69 by opus: nothing blocks merging
Round 3 review: the change meets all seven acceptance criteria, and the round-2 review had no blocking findings left open. What remains is minor: `VERIFY_BLOCK.newTestFailures` is now unused, the cap-block reason when `maxFixRounds` is 0 differs from the criterion's wording, and the live run did not cover feature-merge runs or a resume after raising the cap.

Evidence for run 69: 13 pass, 0 fail
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-85?run=69
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-11T03:36:36Z

---

executor: factory
run: 69
plan: waiting for approval

---

author: factory
created: 2026-12-11T03:51:57Z

---

executor: factory
run: 69
plan: approved by web

---

author: factory
created: 2026-12-11T03:51:58Z

---

executor: factory 5eb57de-dirty
run: 69
starting: implement

---

author: factory
created: 2026-12-11T04:51:32Z

---

executor: factory
run: 69
merge refused: conflict
detail: merge conflict in: _memory/basicTruths/repoStructure.md, packages/core/src/engine/constants.ts, packages/core/src/engine/engine.test.ts, packages/core/src/engine/engine.ts, packages/core/src/engine/prompt.test.ts, packages/core/src/engine/prompt.ts, packages/core/src/engine/verify-report.ts
files:
- _memory/basicTruths/repoStructure.md
- packages/core/src/engine/constants.ts
- packages/core/src/engine/engine.test.ts
- packages/core/src/engine/engine.ts
- packages/core/src/engine/prompt.test.ts
- packages/core/src/engine/prompt.ts
- packages/core/src/engine/verify-report.ts

---

author: factory
created: 2026-12-11T04:51:45Z

---

executor: factory
run: 69
sent back by: web
fix round: 3
comment: resolve merge conflicts

---

author: factory
created: 2026-12-11T05:27:01Z

---

executor: factory
run: 69
merged: 2928eae9bd8e4f4796deda42a9f6c527798a7f46
branch: main
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 69 (branch factory/TASK-85-r1) into main as commit 2928eae9bd8e4f4796deda42a9f6c527798a7f46.

Round 1:
Changed: A non-zero verify test rerun now starts a fix round with source `verify` instead of blocking the run. The round runs fix, sync, verify, review and evidence.
- **Engine:** `recordVerifyOutcome` no longer throws on a bare non-zero exit code. A new `startVerifyFixRound` runs after verify, uses the same restart-safe pattern as the review fix round, and counts `review` and `verify` rounds together against `review.maxFixRounds`. When no rounds remain (or the cap is 0), the run blocks with "the tests still fail after N fix rounds", or "automatic fix rounds are turned off" for 0.
- **Blocks that stay blocks:** a failing rerun combined with another problem (bad or missing transcript, changed worktree) still blocks and lists every reason. The dev-server-did-not-start block throws inside `verify()` before the round starts, so it starts no round either.
- **Fix text:** it gives the command, exit code, failing test names and excerpt, and the full log path. When the agent reports no excerpt it uses the log tail, read with a byte cap (`readLogTail`), and says no test names were reported. `testRun.failingTests` and `testRun.excerpt` are optional, and the verify prompt now asks for them. Factory does not parse runner output.
- **Notes and run page:** the notes heading reads "Fix round N (failed verify)". The run detail API adds `fixSource` to each step. `StepTimeline` shows "fix (failed verify)".
- **Constants:** `FIX_SOURCE.verify`, `VERIFY_BLOCK.testsStillFail`, `VERIFY_FIX_MAX_TEST_NAMES` and `VERIFY_FIX_EXCERPT_MAX_CHARS`.
- **Docs:** `factory-design.md` (verify, fix, Rounds, sync) and `systemArchitecture.md` describe the new behavior and record that it replaces the 2026-12-01 decision, dated 2026-12-10 as a user decision. `repoStructure.md` got a one-line update for the new daemon test file.
- **Tests:** I updated one existing test row and one assertion in `prompt.test.ts`. The prompt test had checked the old "blocks when exit code is not 0" wording.
- Committed as c3b758b on the current branch.
Verified: - `pnpm -r build` and `pnpm -r typecheck` pass.
- `pnpm -r test` passes: web 328 passed, core 864 passed (3 skipped), daemon 268 passed.
- New engine tests in the "a failing verify test rerun" block of `engine.test.ts` cover:
  - round start with source `verify` and the step order fix, sync, verify, review, evidence;
  - fix prompt contents;
  - log-tail fallback;
  - notes heading;
  - cap of 2 then block, cap 0, and the shared review-plus-verify cap;
  - a conflict round not counting;
  - a changed worktree with a failing rerun, a dev server that fails to start, and a failing rerun with a missing transcript, each blocking with no fix step;
  - a restart between the finished verify and the round start, which starts the round once;
  - an old stored report with no new fields.
- New unit tests in `fix.test.ts` cover the fix text, the caps on names and excerpt, the heading and prompt label, and `readLogTail`.
- A daemon route test (`fix-source.test.ts`) checks `fixSource` on fix steps. A web test checks the `StepTimeline` label.
- A missing-guidance block has no code path: the verify prompt tells the agent to do its best and the engine does not block on it. So AC4's "missing-guidance block" has nothing to test beyond the dev-server block, which I covered.
- Not run: the live check with a scratch factoryd through the verify-factory skill. The task brief says to leave that to the verify step.
Left: The live check against a scratch factoryd, planned in the verification plan, is not done. The verify step should run it with the verify-factory skill: a test script that fails until `fixed.txt` exists, `maxFixRounds` 2, then read the notes, the run page and the `/api/runs/<id>` `fixSource` field.

Round 2:
Changed: - **Blocking finding, resume after the cap block:** when `startVerifyFixRound` hits the cap, it now marks the finished verify step `failed`, with the block reason as its error, before it throws the block. Resuming the run then reruns verify, as it did before this task, so the operator can resume after fixing the tests by hand. This is the second of the reviewer's two suggested fixes.
- **Doc comment in `api-routes.ts`:** I moved `fixSourcesByRound` above the "Recorded as the actor of an abort, retry or approve" comment, so `WEB_ACTOR` has its doc comment back.
- **Event order:** `fixSourcesByRound` now keeps the first event it sees for a round. `listEvents` returns newest first, which I confirmed in the store, so the newest start event wins.
- **Tests:** two new resume tests (below), and `prompt.test.ts` now checks that the verify prompt asks for `testRun.failingTests` and `testRun.excerpt`.
- **Not changed:**
  - VF9 (the conflict-round test) and VF13 (the restart test) are as they were.
  - A feature merge run with a failing rerun has no new test; the fix step already starts a fresh session on such runs, as existing tests show.
  - The note that "missing guidance" is not a block anywhere in the code is in the round 1 summary; the task notes are Factory's to write.
  - `maxFixRounds: 0` still says "automatic fix rounds are turned off" rather than "tests still fail after N fix rounds"; I think that wording is the clearer one for 0.
- Committed as b224933.
Verified: - Two new engine tests in the "a failing verify test rerun" block of `engine.test.ts` cover the resume:
  - With `maxFixRounds` 0, the first verify fails and the run blocks with its verify step `failed`. After `resumeRun`, verify reruns and passes, the run reaches `awaiting-human`, and the verify steps are `failed` then `done` with one evidence step.
  - When the tests still fail after the resume, the run blocks again with "turned off", having run verify twice.
- `pnpm -r typecheck` and `pnpm -r build` pass.
- `pnpm -r test` passes: web 328, core 866 passed with 3 skipped, daemon 268.
- I did not rerun the live check with a scratch factoryd.

Round 3:
Changed: - **Merge conflicts:** I merged `main` into `factory/TASK-85-r1`; main had moved because TASK-82 landed. There were conflicts in `constants.ts`, `engine.ts`, `engine.test.ts`, `prompt.ts`, `prompt.test.ts`, `verify-report.ts` and `repoStructure.md`. All are resolved and committed as 6082fd4.
- **TASK-82.2 overlap, one design decision:**
  - Main now makes the verify rerun list its failures in `testRun.failures` and reruns them on the base commit through a `base-tests` step. Main blocked on failures not shown to fail on base.
  - I merged the two so that a failure not shown failing on base now starts the `verify` fix round, and the run blocks only when no automatic round remains.
  - `startVerifyFixRound` reads the latest `base-tests` comparison and puts only the new failures in the fix text. A rerun whose failures all already fail on base starts no round and does not block, as on main.
  - This departs from the approved plan, which had the agent report `failingTests` and `excerpt`. I did not stop to ask; I took this reading of the merge because main's `failures` field already says which tests failed. If you want it handled differently, say so.
- **Report fields:** I dropped my `testRun.failingTests` and kept `testRun.excerpt` as optional. The verify prompt now asks for `failures` (main's wording, with the base-commit sentence changed) and `excerpt`.
- **Block reason:** `VERIFY_BLOCK.testsStillFail` now also lists the failures not shown to fail on base, so the reason still names them.
- **Tests:**
  - My engine tests now use `failures`, the base comparison and main's required report fields (`driveGuidance`, `walkthrough`, `decisions`).
  - Three new tests: all failures already failing on base starts no round; mixed failures list only the new one; a missing-guidance report blocks with no round.
  - A stored-report test now includes main's required fields.
  - Main's tests for blocking on new failures now run with `maxFixRounds: 0`, where blocking is still the behavior.
  - Round and step-order expectations include the `base-tests` step.
- **Docs:** `factory-design.md` and `systemArchitecture.md` are updated for the merged behavior, including that "no documented way to drive the app" is now a real block on main.
Verified: - Ran `pnpm -r typecheck`, `pnpm -r build` and `pnpm -r test` through `save_check`; each exited 0.
- Full test run, from the saved log:
  - web: 26 files passed
  - core: 45 files passed, 1 skipped
  - daemon: 27 files passed
- The three `save_check` logs are under `round-3/round-3/` because the tool nests the folder name I gave it inside the evidence folder.
- After the merge I ran the verify-related engine tests on their own: 102 passed.
- No conflict markers remain in the tree.
- Not run: the live check against a scratch factoryd.

Review: nothing blocked merging. Round 3 review: the change meets all seven acceptance criteria, and the round-2 review had no blocking findings left open. What remains is minor: `VERIFY_BLOCK.newTestFailures` is now unused, the cap-block reason when `maxFixRounds` is 0 differs from the criterion's wording, and the live run did not cover feature-merge runs or a resume after raising the cap.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-1-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
