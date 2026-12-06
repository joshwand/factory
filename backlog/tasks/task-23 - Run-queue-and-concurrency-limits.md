---
id: TASK-23
title: Run queue and concurrency limits
status: Done
assignee:
  - '@factory'
created_date: '2026-11-28T06:37:54Z'
updated_date: '2026-12-06T08:12:22Z'
labels:
  - m4
  - engine
dependencies:
  - TASK-10
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 23000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
factoryd runs one run at a time across every project: RunEngine has a single processing loop with one AbortController, and nextRun() picks from all projects, so a long run in one project holds up every other project (seen 2026-12-05: factory TASK-71.1 queued behind vsagent TASK-159.4). The global concurrencyLimit config field exists but nothing reads it. The user decided (2026-12-05) that limits are configurable globally and per project, defaulting to 3 runs in flight overall and 1 per project. Git and backlog writes are already serialised per main checkout by mainCheckoutMutex.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The global config.yml concurrencyLimit (default 3) caps the runs the engine is processing across all projects, and a per-project concurrencyLimit in factory.yml (default 1) caps each project; queued, awaiting-human, awaiting-plan (once it exists) and blocked runs do not count, and a mid-flight run that is not being processed waits for a free slot, except that the first pass after start() resumes every mid-flight run
- [x] #2 A queued run in one project starts while another project has a run in flight, up to the global limit; tested with two projects and a fake runner
- [x] #3 Within a project a merging run comes first, then a mid-flight run to resume, then queued runs in task priority then ordinal order
- [x] #4 Each run in flight has its own abort signal: engine stop() interrupts all of them and leaves each resumable, a restart resumes them all, and factory restart waits for every one
- [x] #5 Queue position is visible in the web app
- [x] #6 Demonstrated on a scratch factoryd with two projects (verify-factory skill): runs in both projects are in flight at the same time, and a second task in the same project stays queued
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 23 verification plan

### Acceptance criteria

1. AC1 (limits): engine tests with a fake runner gated per run. Config tests check the defaults (global 3, project 1) and that zero, negative and non-integer values are rejected. Tests assert awaiting-human, blocked and queued runs do not count and the RESUMABLE_RUN_STATES states do.
2. AC2 (cross-project start): engine test with two projects and a fake runner, plus a third project against a global limit of 2.
3. AC3 (order): unit tests of the pure selection function covering merging, then mid-flight, then queued by priority, ordinal and run id.
4. AC4 (abort signals): engine test with two runs in flight. stop() aborts both signals, both stay resumable, and a new engine resumes both. `listActiveWork` and `factory restart` are checked with several runs.
5. AC5 (queue position): daemon API test for `queuePosition`, web component tests, and a headless Playwright screenshot against the scratch factoryd.
6. AC6 (live demo): verify-factory skill with two projects and no-spend slow setup commands. Evidence is the API output and screenshots.

### Definition of done

- DoD1: review systemArchitecture.md and repoStructure.md and update them.
- DoD2: update factory-design.md (concurrency bullet and the resolved open question).
- DoD3: narrow tests first, then one full `pnpm -r test`; paste the summary line.

### Edge cases

- A kick during a drain starts new runs without waiting for the others.
- Resume above the limits after a restart.
- A freed slot goes to a queued run in another project.
- A project that does not resolve blocks only its own run.
- Stop during claim, worktree and merge steps (existing merge tests).
- A config reload of the global limit is applied at the next pass.
- Existing `processNext()` tests are unchanged.

### Changes from the saved plan

- The live demo used `worktree.setup: sleep 150` for slow runs instead of a "slow fake agent". The daemon has no fake-agent hook outside tests, and this avoids spend.
- The scratch launch scripts needed a fix first (distinct review model; no dead `fix` model key), because the config they wrote was rejected by the validator.
- No separate test was written for `factory restart`, as the existing `listActiveWork` test already covers several runs.

### Regression checks

The whole core engine suite, the daemon HTTP routes, the web tests, and typecheck across the packages. The full run passed. No lint step was run, because the repo has no lint script.

<!-- factory:end run 23 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session e5be78ef-6eef-49d7-b09d-db7c857aaa9f:
Changed: The engine now processes runs concurrently under a global and a per-project limit.

- **Config** (`config/schema.ts`):
  - The global `concurrencyLimit` default goes from 1 to 3.
  - factory.yml gets a per-project `concurrencyLimit`, default 1.
  - Both must be positive integers.
- **Scheduling** (new `engine/scheduling.ts`):
  - In flight means a state in `RESUMABLE_RUN_STATES`, or a run the engine is processing right now. Queued, awaiting-human and blocked runs do not count.
  - Order is merging first, then mid-flight, then queued runs by task priority, ordinal and run id. Priority and ordinal come from the watcher's task snapshot.
  - Mid-flight runs not being processed (after a restart) always resume, even above the limits. Queued runs start only while both the project and the global limit have room.
  - `queuePositions` numbers the queued runs.
- **Engine** (`engine/engine.ts`):
  - `drain()` now starts runs as limits allow and re-checks whenever a run finishes or `kick()` is called.
  - Each run runs in its own `AsyncLocalStorage` scope holding its own AbortController, so the existing `this.abort` uses in step code needed no change.
  - `stop()` aborts every run in flight.
  - `processNext()` and `nextRun()` still work for the existing tests and ignore the limits.
  - New `concurrencyLimit` option, read at every pass.
- **Daemon**: factoryd passes the global limit to the engine and applies a changed `config.yml` value live. Run summaries (API) carry `queuePosition`.
- **Web**: the board card, runs table and task page show "queued (#N)".
- **Docs**: updated `systemArchitecture.md`, `repoStructure.md` and `factory-design.md` (concurrency bullet and open question 1).
- **Scratch factoryd script fix** (`launch.sh`, `seed-project.sh`, `lib.sh`): the generated config used the same model for implement and review, which the config validator now rejects. The daemon then fell back to port 4747 and only the busy port stopped it. The scripts now use a different review model (`VF_REVIEW_MODEL`, sonnet) and no longer write the dead `fix` model key.

Factory restart needed no change: `listActiveWork` already lists every mid-flight run and the restart waits until the list is empty.

Two commits on the branch.

I accidentally ran two `git commit`s inside the worktree during the demo (a zsh quoting slip). I removed the stray backlog task files and recommitted, so the branch has no backlog changes from me.

Definition of done item 3 asks for the full-test summary line in the task notes. I can't write notes, so factory should paste this from the full run:
- core: 35 files passed, 1 skipped; 622 tests passed, 3 skipped.
- daemon: 22 files, 200 tests passed.
- web: 15 files, 226 tests passed.
Verified: - **Full test run:** `pnpm -r test` passed, per the counts above (`full-test.log`). `pnpm -r typecheck` is clean for core, daemon and web (`typecheck.log`).
- **New tests:**
  - `scheduling.test.ts`: pure-function tests for order, limits, the in-flight rules and queue positions.
  - `concurrency.test.ts`: a gated fake runner over three projects. It covers a run starting in another project while one is in flight, a same-project run staying queued, the global cap, a project limit of 2, a kick starting a run without waiting, and per-run abort signals. It also covers stop leaving both runs implement/interrupted, a restart resuming both, over-limit resume, and awaiting-human and blocked runs not counting.
  - Config defaults and rejection of bad values; the `queuePosition` API test; web card tests.
- **Live demo (AC6):** a scratch factoryd with two projects whose `worktree.setup` is `sleep 150`, so no agent spend. `api-runs-concurrent.json` shows runs in both projects in `prepare` at the same time. The second task in each project stays queued with `queuePosition` 1 and 2. The runs page and board screenshots show "queued (#1)" and "queued (#2)".
- **Stop and restart on the scratch factoryd:** after `factory stop` and `start`, both in-flight runs got an interrupted prepare step and a new running one (`stop-resume-two-runs.txt`). The `sqlite3` query run right after `stop` printed an "unable to open database file" error, so only the post-restart rows come from a good read.
- **Scratch cleanup:** the scratch instance was cleaned up afterwards.

Not tested: the live reload of `concurrencyLimit` from `config.yml`. I only typechecked that code, and the demo's `config.yml` change to 3 did not exercise it. I also did not test the `factory restart` command with two runs in flight. It relies on the existing `listActiveWork` test, which already uses several runs.
Left: Nothing blocks the task. An awaiting-plan state does not exist yet, so only the other states in the not-counted list are checked. Queue position is global in scheduler order, not per project. A queued run in a project at its limit shows a position that counts runs from other projects ahead of it.
Evidence: /Users/josh/.factory/runs/23/evidence/verification-plan.md: the plan saved before coding
/Users/josh/.factory/runs/23/evidence/full-test.log: full `pnpm -r test` output (core, daemon and web all pass)
/Users/josh/.factory/runs/23/evidence/typecheck.log: `pnpm -r typecheck` output
/Users/josh/.factory/runs/23/evidence/api-runs-concurrent.json: scratch factoryd /api/runs with runs in two projects in prepare at once and the second tasks queued at positions 1 and 2
/Users/josh/.factory/runs/23/evidence/verify-factory/runs-queue-01-runs-queue.png: runs page screenshot showing "queued (#1)" and "queued (#2)"
/Users/josh/.factory/runs/23/evidence/verify-factory/runs-queue-01-runs-queue.aria.txt: ARIA snapshot of the runs page with the queue positions
/Users/josh/.factory/runs/23/evidence/verify-factory/board-queue-01-board-queue.png: board screenshot during the demo
/Users/josh/.factory/runs/23/evidence/verify-factory/board-queue-01-board-queue.aria.txt: ARIA snapshot of the board during the demo
/Users/josh/.factory/runs/23/evidence/stop-resume-two-runs.txt: stop and restart of the scratch factoryd, with both in-flight runs interrupted and resumed
/Users/josh/.factory/runs/23/evidence/docs-diff-stat.txt: written by an earlier command before the docs commit, so it is not a reliable record of the docs diff
Plan file: saved before the first commit

Review of run 23 by opus: blocks merging
Most of the work is solid: the config limits, cross-project concurrency, queue order, a separate abort signal per run, queue position in the web app and the docs are in place and tested. It blocks because a run that a reply, an approval or a send-back moves back into a mid-flight state starts at once and ignores the per-project and global limits, so acceptance criterion 1 is not met. The design doc says only resumes after a restart may go over the limits. Smaller points: launch.sh still writes concurrencyLimit 1, and the merge-waiting comment in ApproveActions.tsx no longer matches how the engine schedules merges.

Fix round 2 (review), session e5be78ef-6eef-49d7-b09d-db7c857aaa9f:
Changed: I fixed the blocking finding: a run that a reply, approval or send-back moves back into flight now respects the limits.

- **Scheduling** (`engine/scheduling.ts`, `engine/engine.ts`):
  - `selectRunsToStart` now counts only runs the engine is processing against the limits. A mid-flight run that is not being processed waits for a free slot in its project and overall, and takes the next slot ahead of queued runs.
  - `start()` sets a one-shot flag so the first pass after a start still resumes every interrupted run, even above the limits.
  - A scheduling failure is now logged and the drain carries on, so `stop()` still waits for runs in flight.
- **Tests:**
  - `scheduling.test.ts`: the resumed-run cases.
  - `concurrency.test.ts`: a new engine test with a project limit of 1 where run 2 is resumed from awaiting-human while run 1 is in flight. Run 2 waits, then starts when run 1 finishes.
- **Merge wait text** (`ApproveActions.tsx`): it now says "Waiting for a free run slot before merging." instead of waiting for the engine's current run.
- **Scratch factoryd script** (`launch.sh`): it now writes `concurrencyLimit: 3`.
- **Docs:** the design doc and `systemArchitecture.md` now describe the restart rule and the slot rule.

Not changed:
- The `queuePositionOf` quadratic cost: it is fine at current queue sizes.
- Queue position stays global. A run marked #2 in one project can start before #1 in a project that is at its limit.
Verified: - **Narrow tests:** `scheduling.test.ts` and `concurrency.test.ts` pass (18 tests).
- **Typecheck:** `pnpm -r typecheck` is clean.
- **Full suite:** `pnpm -r test` passed on the second run. The first run had one failure, `projects-sync.test.ts` "re-syncs when config.yml changes", a file-watch timing test. It passed 3 of 3 when rerun alone and then in the full rerun. I did not find a cause, and my change only touches that path to compare the global limit. Treat it as a probable flake, not proven unrelated. Both logs are saved.
- **Counts from the passing run:**
  - core: 624 passed, 3 skipped
  - daemon: 200 passed
  - web: 226 passed
- **Not re-run:** the live scratch factoryd demo. The reply, approve and send-back paths are covered only by the engine test with a fake runner.
Left: 
Evidence: /Users/josh/.factory/runs/23/evidence/round-2/scheduling-concurrency-tests.log: the scheduling and concurrency tests pass, including the new resumed-run cases
/Users/josh/.factory/runs/23/evidence/round-2/typecheck.log: `pnpm -r typecheck` output
/Users/josh/.factory/runs/23/evidence/round-2/full-test.log: first full run, with the one flaky projects-sync failure
/Users/josh/.factory/runs/23/evidence/round-2/projects-sync-rerun.log: the flaky test passing 3 of 3 when rerun alone
/Users/josh/.factory/runs/23/evidence/round-2/full-test-rerun.log: second full run, all packages pass

Closed by hand (2026-12-06). Run 23 blocked at round 2 verify on the wall-clock limit although verify had finished: a backgrounded factory restart in its live demo held the session open (TASK-73 fixes this). Round 2 review was run by hand on the branch with factory's review instructions: not blocking; the round 1 blocking finding (resumed runs ignoring the limits) is addressed. AC1 was reworded on 2026-12-06 (user) to match the code: only runs the engine is processing count against the limits. Two review points fixed on the branch in 77bf7a2: the restart override now clears on the first pass even when it starts nothing (new test, which fails without the fix), and the isInFlight comment. Open low-severity points: a run waiting for a slot shows its step state with no waiting label; the reply and approve paths are tested by writing run state directly; queue position is counted across all projects. Full run after the fix, pnpm -r test exit 0: web Tests 226 passed (226); core Tests 625 passed | 3 skipped (628); daemon Tests 200 passed (200); pnpm -r typecheck exit 0. Merged into main as 083a223 (code identical to the tested branch). Run 23 aborted through the API so it does not stay open.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-05T21:39:50Z

---

executor: factory 6ad8eb8-dirty
run: 23
starting: worktree

---

author: factory
created: 2026-12-05T22:35:26Z

---

executor: factory
run: 23
blocked: verify
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-06T08:12:05Z

---

executor: factory
run: 23
aborted by: web

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
factoryd now runs several runs at once: config.yml concurrencyLimit (default 3) caps runs being processed across all projects and factory.yml concurrencyLimit (default 1) caps each project. Each run has its own abort signal, so stop, restart recovery and factory restart handle several runs. Within a project, merging runs go first, then mid-flight runs, then queued runs by task priority and ordinal; the web app shows queue position. A mid-flight run moved back into flight by a reply, approval or send-back waits for a free slot; only the first pass after start resumes every mid-flight run. Verified by the full test suite (exit 0), typecheck, a two-project live demo and two reviews (round 2 by hand, not blocking). Takes effect after factory restart.
<!-- SECTION:FINAL_SUMMARY:END -->
