---
id: TASK-62
title: 'Engine: steps can repeat within a run (rounds)'
status: Done
assignee:
  - '@factory'
created_date: '2026-12-03T06:08:37Z'
updated_date: '2026-12-03T06:28:37Z'
labels:
  - m2
  - engine
dependencies:
  - TASK-12
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 53000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The engine assumes each step role runs once per run: a finished step of a role is never rerun, the latest verify and review outputs are looked up by role across the whole run, the verify worktree baseline is taken once per run, evidence files go in one folder per run, and the evidence-notes guard is per run. Several upcoming tasks need steps to repeat within a run: TASK-13 (fix loop: fix, verify and review repeat each round), TASK-31 (a human send-back moves an awaiting-human run back through fix, verify and review; Approve reruns verify and review when base moved) and TASK-30 (a sync step before every verify). This task makes steps repeatable once, in a form all three can use, without changing what a run does today. Decided with Josh 2026-12-02 so that TASK-13 does not build a version that only fits automatic review rounds, and to keep TASK-13 small enough for one factory run.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Steps carry a round number, added by a store migration; existing steps become round 1 and new runs start in round 1
- [x] #2 The checks that skip a finished step, the latest verify and review output lookups, the verify worktree baseline, the evidence-notes guard and the evidence folder are scoped to the run's current round instead of the whole run
- [x] #3 The engine has one entry point that starts a new round from a given step (for example from fix, or from verify), usable by the fix loop and by send-back and merge-time reruns
- [x] #4 A run stopped mid-round resumes in its current round after a restart, without rerunning steps that round already finished or redoing earlier rounds; tests cover a restart in round 2
- [x] #5 Each round's evidence goes in its own subfolder of the run's evidence folder, and earlier rounds' files are kept
- [x] #6 A run that never leaves round 1 behaves exactly as before: existing core, daemon and web tests pass unchanged apart from fixture updates for the new column, and the web timeline still renders runs from before the migration
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 16 verification plan

### Design I will build
- Store migration 5 adds `round INTEGER NOT NULL DEFAULT 1` to `steps` and to `runs` (the run's current round). Existing rows become round 1. `Store.createStep` stamps the run's current round; `listSteps` and `latestStepOutput` get an optional round filter; the run's round can be set through `updateRun`.
- Evidence folder: round 1 keeps using the run's evidence folder root (so a run that never leaves round 1 is unchanged); round N >= 2 uses `evidence/round-N/`. Earlier rounds' files are never removed. Artifact paths stored in evidence results are relative to the evidence root, so they keep working in the web app.
- Engine: finished-step checks, latest verify report, verify baseline, evidence-notes guard and evidence dir are scoped to `run.round`. One public entry point `RunEngine.startRound(runId, fromRole)` bumps the round, sets the run state and kicks the engine; the process loop runs only the steps from that role onwards in the round.

### Acceptance criteria
1. Migration: a store test opens a database at schema version 4 with steps rows, migrates, and checks every step is round 1 and a new run is round 1.
2. Scoping: engine tests create a round 2 and check that a round-1 finished verify/review does not satisfy round 2, that the latest verify report is the round-2 one, that the baseline is retaken in round 2, that the evidence-notes guard is per round, and that evidence goes to `round-2/`.
3. Entry point: engine test calls `startRound` from verify and checks error cases for role, missing run, wrong state, open question, running step and stopping engine.
4. Restart in round 2: engine test stops the engine during round-2 review, then a new engine instance must run only review (with the interruption note) and evidence, without rerunning round 1 or the finished round-2 verify.
5. Subfolders: test that round 1 files stay in the root, round 2 writes under `round-2/`, and round-1 files still exist afterwards.
6. Regression: the full existing core, daemon and web suites pass unchanged; a web test renders a timeline from steps with and without a `round` field.

### Definition of done
1. Read systemArchitecture.md and repoStructure.md; update the store, engine and evidence description (rounds, `round-N` folders, migration 5).
2. Update factory-design.md with the round model and the evidence folder layout.
3. Narrow tests (`pnpm --filter @factory/core test`) then one final `pnpm -r test`; also `pnpm -r typecheck`. Save the summary lines.

### Edge cases
- Round 1 with no round field in older API payloads (web timeline treats missing round as 1).
- `startRound` on a run that is not awaiting-human or mid-flight, with a role not in the round sequence, while the engine is stopping, or while a step is running or a question is open.
- Interrupted step in round 2 counts attempts only within round 2 (MAX_STEP_ATTEMPTS).
- Old verify-baseline and evidence-notes events without a round count as round 1.
- Budget: run cost stays summed over the whole run.

### Regression areas to re-check (beyond the suite)
- Daemon API route returning steps (extra `round` field), `factory restart` active-work listing, orphan cleanup, evidence route listing with a `round-2` subfolder (checked by reading the code: the listing is recursive; no new daemon test).
- Web StepTimeline with old-shape steps.

### Changes from the plan as saved
- The plan said the entry point would accept "fix, verify or review". It accepts only `verify` for now (`ROUND_START_ROLES`), because no fix step exists yet and a round starting at review has no verify report in its round, so the evidence step would report that verify had not run.
- The plan mentioned a test for a question asked in round 2. I dropped it: the reply target already picks the latest asking step by ordinal, and no code changed there.
- The plan listed `core-tests.log`, `daemon-tests.log` and `web-tests.log`; I saved `core-tests.log` and the combined `full-test.log` instead.

<!-- factory:end run 16 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 392b5465-c273-40b9-b786-bdfdad57e598:
Changed: Steps and runs now carry a round, and the engine can start a new round from verify. There is one entry point for this, `RunEngine.startRound(runId, "verify")`. It can't start from `fix` yet, because that step doesn't exist until TASK-13.

- **Migration 5** adds `round INTEGER NOT NULL DEFAULT 1` to `steps` and to `runs`, so existing rows become round 1.
  - `createStep` stamps the run's current round.
  - `listSteps(runId, round?)` and `latestStepOutput(runId, role, state, round?)` take an optional round filter.
- **Engine scoping:**
  - The finished-step checks, latest verify report, verify baseline, evidence-notes guard, review and verify attempt counts, verify transcript check and evidence dir all use the run's current round.
  - New baseline and notes events carry a `round`; older events count as round 1.
  - Claim, worktree and prepare run only in round 1.
  - Run cost and budget stay per run.
- **`startRound(runId, from)`** raises the round, records a `run.roundStarted` event and sets the run state for that role. The engine's run loop then reruns that role and every later one.
  - It throws `RoundError` for an unsupported role, a missing run, a run in the wrong state, a running step, an open question, or a stopping engine.
  - `ROUND_START_ROLES` is `[verify]` today. A role that is not in it is refused, so `startRound` will also take `fix` once TASK-13 adds that step.
- **Evidence folders:**
  - Round 1 still writes directly in the run's evidence folder. This keeps round-1 runs unchanged, as the task requires.
  - Round N after 1 writes in `evidence/round-N/`, with its own `evidence.md`, `factory/` capture and agent files. Earlier rounds' files are kept.
  - Stored evidence results keep paths relative to the evidence root (`round-2/check.log`).
- **Web:** `StepRecord` has an optional `round`. Nothing in the timeline UI changed.
- **Docs:** `factory-design.md` has a new Rounds section, and `systemArchitecture.md` and `repoStructure.md` are updated.

Decision for you: the criteria say each round gets its own subfolder, but also that a round-1-only run behaves exactly as before. I kept round 1 at the evidence root and gave later rounds `round-N/`. If you want round 1 in `round-1/` too, it is a small change, but it moves existing runs' evidence.
Verified: - **Typecheck:** `pnpm -r typecheck` is clean for core, daemon and web (`typecheck.log`).
- **Full test run:** `pnpm -r test` passes (`full-test.log`):
  - core: 485 passed, 3 skipped (30 files passed, 1 skipped)
  - daemon: 165 passed
  - web: 186 passed
- **Existing tests:** the core, daemon and web tests that existed before this work needed no changes. Before I added any tests, the first core run passed 477 tests and skipped 3.
- **New tests, in `engine.test.ts` and `store.test.ts`:**
  - **Migration:** a version 4 database gets round 1 on every existing step and run, and new runs start in round 1.
  - **Store round filters:** `createStep`, `listSteps` and `latestStepOutput` stamp and filter by round.
  - **Round 2 run:** `startRound` from awaiting-human reruns verify, review and evidence, and not implement or claim.
  - **Round evidence:** round 1 files stay at the root, round 2 files go in `round-2/`, and each round has its own `evidence.md`. The stored artifact paths are root-relative.
  - **Per-round scoping:**
    - There is one verify baseline per round.
    - The evidence notes are written once per round.
    - The latest verify report and results come from the current round only.
    - Interrupted-attempt counts are per round.
  - **Restart in round 2:** the engine stops during round-2 review. A new engine reruns only that review, with the interruption note, then evidence. Round 1 is untouched and the finished round-2 verify is not rerun.
  - **`startRound` errors:** the refusals listed above are all covered.
  - **Web:** a timeline test renders steps with and without `round`.
- **Docs:** `docs-diff.log` has the memory and design doc diff.
- **Not verified:**
  - I did not run a real factoryd with a real agent, or the live web app. Only the unit and integration tests (fake session runner, real git and SQLite) ran.
  - I did not add a daemon test for an evidence listing that contains a `round-2` folder. The code reads the existing listing and found it recursive.
Left: - **Round caller:** nothing calls `startRound` yet. TASK-13 (fix loop), TASK-31 (send-back and merge-time rerun) and TASK-30 (sync step) need to call it and add their own roles to `ROUND_START_ROLES`. `startRound` also needs `fix` added to `RUN_STATE_FOR_ROLE` when TASK-13 adds that step.
- **Round 2 evidence in the web app:** the web app shows only the root `evidence.md`, which is round 1's. Round 2 evidence files are listed but have no `evidence.md` link until a task teaches the web app which round to show.
- **Timeline round:** the step timeline does not show the round column.
- **Task notes:** the final summary line `pnpm -r test` result is in the `verified` field above, ready to paste into the task notes. I did not edit task files.
Evidence: verification-plan.md: the plan saved before any edit
typecheck.log: `pnpm -r typecheck` for core, daemon and web, clean
core-tests.log: `pnpm --filter @factory/core test`, 485 passed and 3 skipped, includes the new round and migration tests
full-test.log: final `pnpm -r test` over web (186 passed), core (485 passed, 3 skipped) and daemon (165 passed)
docs-diff.log: diff of the design and memory doc updates
git-diff-stat.log: stat of the two commits' changes
Plan file: saved before the first commit

Evidence for run 16: 11 pass, 1 fail
Failing: check 2
Run page: http://127.0.0.1:4747/p/factory/t/TASK-62?run=16
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-03T06:10:20Z

---

executor: factory 67b6130-dirty
run: 16
starting: worktree

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Steps now carry a round number (store migration 5; existing steps and new runs are round 1). Finished-step checks, the latest verify and review lookups, the verify worktree baseline, the evidence-notes guard and the evidence folder are scoped to the current round; later rounds write evidence under round-N/ and keep earlier files. RunEngine.startRound starts a new round and a restart resumes mid-round without redoing finished steps (test covers round 2). Docs: systemArchitecture.md, repoStructure.md and a new Rounds section in factory-design.md. Factory run 16 implemented and verified it ($1.14 implement, $0.25 verify). User approved; merged to main as 05b213f (git merge --no-ff factory/TASK-62-r1). pnpm -r test on merged main: core 485 passed and 3 skipped, daemon 165, web 186, exit 0.

Known gap the user accepted: startRound accepts only verify as the starting step, narrower than the task text (fix, send-back and merge-time reruns); the fix loop (TASK-13) will need to widen it. The evidence page showed one fail: the verifier reported the worktree-unchanged check as pass without citing an artifact file (see TASK-63).
<!-- SECTION:FINAL_SUMMARY:END -->
