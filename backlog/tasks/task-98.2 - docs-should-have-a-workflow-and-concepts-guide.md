---
id: TASK-98.2
title: docs should have a workflow and concepts guide
status: Done
assignee:
  - '@factory'
created_date: '2026-12-11T14:26:11Z'
updated_date: '2026-12-19T06:22:46Z'
labels: []
dependencies:
  - TASK-98.1
documentation:
  - _memory/knowledgeBase/designs/factory-design.md
parent_task_id: TASK-98
ordinal: 105000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A user handing a task to factory needs to know what happens to it, what they must do at each wait, and what factory will and will not touch. The design doc (_memory/knowledgeBase/designs/factory-design.md section 6 and 8) has this for agents and designers; this page is for users.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 docs/workflow.md follows one run from trigger to merge: trigger (assignee and ready status), plan and plan approval (including approval by moving the task to In Progress), claim, worktree, implement, verify, review, fix rounds, evidence, approve and merge, send back with comments
- [x] #2 The page explains operator questions: how an agent asks, where the question appears, and how to reply from the web app and the CLI
- [x] #3 The page explains subtask feature branches, the parent's feature merge run, and the opt-out label
- [x] #4 The page explains concurrency limits, budgets, and what factory will not do: switch the main checkout, write under ~/.claude, let agents edit task files, change a project's config without approval
- [x] #5 Every behaviour the page describes matches the code on the branch; the verify step cites the source for each section
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 95 verification plan

### Implementation plan

This is a documentation task: one new page, `docs/workflow.md`, plus an index entry and memory updates. No code changes. Everything the page says must come from the code, with the design doc as a map. Where the two disagree, the code wins.

1. **Gather facts from the code first.** For each section below, write down the source file and symbol, so the verify step can cite it. Start from these:
   - Trigger rule: the watcher in `packages/core/src/watcher/` (trigger assignee, `ready` status, no open run, dependencies not all done wait, main checkout off base starts no runs).
   - Run steps: `packages/core/src/engine/engine.ts`, `plan.ts`, `fix.ts`, `review.ts`, `merge.ts`, `sync.ts`, `evidence.ts`, `target-branch.ts`, `feature-merge.ts`, `open-questions.ts`, `human-wait.ts`.
   - Config defaults: `packages/core/src/config/schema.ts`. Defaults I saw: `perRunUsd` 10, `perStepTurns` 80, `perStepMinutes` 45, `review.maxFixRounds` 2, project `concurrencyLimit` default via `DEFAULT_PROJECT_CONCURRENCY_LIMIT`, global default via `DEFAULT_CONCURRENCY_LIMIT`, `verify.liveCheckUsd` default via `DEFAULT_LIVE_CHECK_USD`, opt-out label default via `DEFAULT_FEATURE_BRANCH_OPT_OUT_LABEL`. Read the actual constant values; do not copy numbers from the design doc.
   - Guards: `packages/core/src/guard/` (deny hook, backlog-folder check) and `packages/core/src/git/` (the main checkout is never switched).
   - CLI commands: `packages/daemon/src/cli.ts`, `reply.ts`, `approve.ts`, `resume.ts`. Web actions: `packages/web/src/components` (`PlanReview`, `ApproveActions`, `ReviewActions`, `BlockedActions`, `NeedsYou`). API routes: `packages/daemon/src/http/api-routes.ts`.
   - The ~/.claude claim: a grep found no code that writes under `~/.claude`. Factory only reads `~/.claude.json` (MCP discovery) and the transcripts folder. Agent writes outside the worktree are denied by the PreToolUse hook. Word that bullet as what the code does. Do not claim a dedicated ~/.claude guard unless one is found. If the code does not support the claim, ask the operator.
2. **Write `docs/workflow.md`, written for a user, in plain prose.** No emoji, no coined terms. Sections:
   - Overview. One run in a short ordered list, with a pointer to the design doc for builders.
   - Handing a task over (AC 1). The trigger assignee (default `@factory`) plus the ready status. The task must have no open run, and its dependencies must be done. After an abort, the task must newly re-enter ready.
   - Plan and plan approval (AC 1). The run parks in `awaiting-plan` while the task stays in ready. Choices: Approve plan (web), `factory approve <run>`, move the task to In Progress by hand (counts as approval), send back with a comment, or abort. Missing context paths are shown. Approval is always the operator's. Criteria changes are applied only at approval.
   - After approval (AC 1). Claim, the worktree on `factory/<task>-r<run>`, prepare and setup, base-sync, implement, sync, verify (test rerun and the live checks allowance), review (different model, read-only), fix rounds (up to `maxFixRounds`, conflict rounds do not count, human send-backs are uncapped), evidence (what is in the evidence page, the task moves to Pending Review). Include what the user sees at each wait: the chips and the Needs you strip.
   - Approve and merge, and send back with comments (AC 1). Merge with `--no-ff` in a temporary worktree. Tests run when base moved. A refusal returns the run to awaiting-human with a reason. Close-out ticks criteria, sets Done and removes the worktree.
   - Blocked runs. Reasons, Abort, Retry and Resume with higher limits.
   - Operator questions (AC 2). How an agent asks (`ask_operator`; review has no such tool). Where it appears: a callout on the task page, the Needs you strip, a task comment and the run API. How to reply: the reply box in the web app, `factory reply`, and `POST /api/runs/:id/reply`. Several questions get one reply, and the reply resumes the same session. Check the exact CLI syntax in `reply.ts`.
   - Subtasks and feature branches (AC 3). A subtask targets `feature/<parent-id>`. The opt-out label (`featureBranch.optOutLabel`, default `no-feature-branch`) is read from the parent. Task files still land on base, so a subtask shows Done while its code is only on the feature branch. The parent's feature merge run: it waits until the subtasks are Done or archived, has no plan or implement step, verifies the combined diff, and on Approve merges and deletes the feature branch.
   - Limits and what factory will not do (AC 4). Global and per-project concurrency, queue order and "queued (#N)". Budgets per run, per step turns, per step minutes, `liveCheckUsd`, and what happens at a limit (block, then Resume). Factory will not switch the main checkout's branch (holds backlog writes while it is off base). It will not write under ~/.claude. It will not let agents edit task files (hook, post-step diff check, revert and flag). It will not change a project's config without approval (it only reports a warning on `auto_commit` and an invalid config).
   - Each section ends with a short "Source" line that lists the files and symbols, for the verify step (AC 5). Links go to the repo-relative paths.
3. **Index the page.** In `README.md`, replace the "There are no pages under `docs/` yet" sentence with a one-line entry for `docs/workflow.md` between the `docs-index` markers. Keep the markers. Keep the note that later pages are added there, because sibling subtasks (TASK-98.x) add more pages.
4. **Memory updates (definition of done 1).** In `_memory/basicTruths/repoStructure.md`, update the README bullet: `docs/` now exists and holds `workflow.md`. Check `systemArchitecture.md` for any mention of docs or the README; it needs no change if nothing there is affected. Record that in the task notes.
5. **Design doc (definition of done 2).** Reconcile `factory-design.md` only if reading the code finds a deviation. Otherwise state in the notes that none is needed, because the page documents existing behaviour. Any deviation found goes into the page as the code behaves, and into the design doc.
6. **Tests (definition of done 3).** Run the narrowest check first: confirm the README index markers are intact and every link in `docs/workflow.md` resolves to an existing file. Then run `pnpm -r test` once at the end and paste the summary line in the task notes.

### Verification plan

The change is documentation only. It has no UI, CLI or API change, so there is nothing new to drive in the running app. Still, I will run one check in the running app so the page's operator-question and approval claims are tested against real behaviour. The check uses the `verify-factory` skill (Launch, Drive, Cleanup) against a scratch instance. It includes `$S/drive.py journey plan-to-review` (about $0.22 in agent spend) and a CLI transcript of `factory approve` on an awaiting-plan run and `factory reply` on a `seed-agent-task.sh question` task (about $0.2). The total is about $0.45, which is under the $2 allowance. Nothing else costs money.

### Scenarios

1. **User hands over a task and follows the page to merge.**
   1. Read the page's trigger section.
   2. Seed a task with the trigger assignee in ready.
   3. Confirm a run appears and parks at awaiting-plan, as the page says.
   4. Approve the plan.
   5. Confirm the run reaches awaiting-human with a Ready for review chip.
   6. Approve and confirm the merge.
2. **User approves the plan by moving the task to In Progress.** Read the page, move the task by hand, and confirm the run proceeds as the page says.
3. **An agent asks a question.** Seed a `question` task, find the question in the callout, the Needs you strip and the task comment, and reply from the web app and from `factory reply`.
4. **A user sends back with comments.** At plan and at review, send back with a comment and confirm the page's description (a new plan version; a human fix round).
5. **Error and empty cases.** `factory approve` on a run that is not awaiting-plan prints an error and exits 1. A task with no assignee starts no run. A task with open dependencies waits.
6. **Subtask and feature branch.** Read the page against `target-branch.ts` and `feature-merge.ts`, with the opt-out label read from the parent. This is covered by code reading and the existing unit tests, because a live feature-merge journey would exceed the useful scope.

### Expected methods

Acceptance criteria:

1. AC 1 (the run from trigger to merge): read. I will check each step in the page against the code, and observe the trigger, plan wait, approval and merge in the scratch app.
2. AC 2 (operator questions): observed for the web reply and the `factory reply` transcript. Read for the API route.
3. AC 3 (subtask feature branches, the parent's feature merge run, the opt-out label): read, against `target-branch.ts`, `feature-merge.ts`, `schema.ts` and their tests.
4. AC 4 (concurrency, budgets, what factory will not do): read, against `schema.ts` defaults, `scheduling.ts`, the guard and git code.
5. AC 5 (the page matches the code, the verify step cites the source per section): read. The page has a Source line per section, and I will open each cited file and symbol.

Definition of done:

1. DoD 1 (basicTruths reviewed): read the diff of `repoStructure.md`, or the recorded no-change reason for `systemArchitecture.md`.
2. DoD 2 (design doc reconciled): read the diff or the recorded reason.
3. DoD 3 (tests): test. The narrowest check is link and index integrity. `pnpm -r test` passes once, with the summary line pasted into the task notes.

### Edge cases and nearby checks

- Re-check that the README `docs-index` markers are intact and the Documentation section reads correctly.
- Confirm no behaviour is described that the code does not have, especially the `~/.claude` claim, which I found no dedicated guard for. The page must say what the code does.
- Check that the defaults quoted on the page match `schema.ts`.
- Check that the commands quoted on the page run with `--help`.
- Run `$S/cleanup.sh` and confirm that port 4747 is untouched.

<!-- factory:end run 95 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 3fe84324-4804-49e9-8124-6540b6656fb0:
Changed: Added docs/workflow.md, a user guide to one run. It covers trigger, plan approval (including approving by moving the task to the active status), claim, worktree, implement, verify, review, fix rounds, evidence, approve and merge, send back, blocked runs, operator questions (web and `factory reply`), subtask feature branches and the opt-out label, concurrency, budgets, and what factory will not do. Each section ends with a Source line naming the files and symbols. README.md now lists the page between the docs-index markers. repoStructure.md now says docs/ holds workflow.md. No code changed.
Verified: Link check: every link in the page resolves, and the README markers and entry are intact (docs-links.log, exit 0). `pnpm -r test` passed (exit 0). The daemon package summary is 297 tests passed; I only saved the last 60 lines, so the other packages' summary lines are not in the log. Page content comes from two read-only code surveys by subagents, plus my own reading of trigger.ts, scheduling.ts, schema.ts, target-branch.ts, feature-merge.ts, operator-question.ts and the guard files. I grepped each symbol named in a Source line and fixed three that pointed at the wrong file. Defaults quoted come from schema.ts.
Left: 1. I did not run the live scratch-app check from the plan: `verify-factory` journey plan-to-review, `factory approve` and `factory reply` transcripts, and `--help` checks of the quoted commands. The verify step still needs to do it.
2. The ~/.claude bullet says what the code does, not what the task wording asks for. No guard is specific to ~/.claude. A hook denies file-tool writes outside the worktree, which includes ~/.claude, but it does not see Bash writes. Factory itself only reads `~/.claude.json`. If you want a stronger claim, that needs a code change.
3. A few things I found in the code that the page does not mention. The `review-blocks` status chip is unreachable, because a run with a still-blocking review shows as Ready. A run blocked at plan or base-sync cannot be Resumed. The `abort` and `retry` actions have no CLI command. The page states the second and third.
4. I made no design doc edit, because the page documents behaviour that already exists. I did not diff the design doc against the code. systemArchitecture.md needed no change, because it has no docs or README mention.
Evidence: /Users/josh/.factory/runs/95/evidence/docs-links.log: link check of docs/workflow.md and the README docs-index entry, exit 0.
/Users/josh/.factory/runs/95/evidence/pnpm-test.log: tail of `pnpm -r test` output, exit 0. The summary lines for the daemon package (29 files, 297 tests) are in it.

Review of run 95 by opus: blocks merging
docs/workflow.md is thorough and most of it matches the code, but three statements are wrong, so acceptance criterion 5 (the page matches the code) is not met. The budgets table puts `verify.liveCheckUsd` and `review.maxFixRounds` under `budgets` in the global config.yml, where the schema drops them without an error. The page also says the review step gets the Backlog-folder check, which only runs after implement, fix and verify, and it understates that `worktrees prune` deletes blocked runs' worktrees. The reasons for leaving systemArchitecture.md and the design doc unchanged, and the test summary line, are not visible anywhere.

Fix round 2 (review), session 3fe84324-4804-49e9-8124-6540b6656fb0:
Changed: I edited docs/workflow.md to fix Problems 1, 2, 3 and 6 and the optional omission from the review, and committed. (1) The budgets table now says only `perRunUsd`, `perStepTurns` and `perStepMinutes` go under `budgets` in the global config.yml (a project's factory.yml can override them). `verify.liveCheckUsd` and `review.maxFixRounds` are read only from factory.yml. (2) The Backlog-folder check now lists implement, fix and verify, not review. The page also says the plan and review agents are read-only. (3) The `worktrees prune` row now says it removes the worktree and branch of aborted or blocked runs that ended more than the duration ago (default 7d). I confirmed in prune.ts and `pruneRunWorktrees` that it deletes the branch too, so a pruned blocked run cannot be resumed. (6) Merge-time tests now run if the target moved since the run branch last took it in (the sync before verify). Also added: moving a task to done by hand closes a run that is waiting for plan approval or review, without merging it.
Verified: The docs link check and the README index markers pass (round-2/docs-links.log, exit 0). `pnpm -r test` passes (exit 0): web 402 tests, core 1109 passed and 3 skipped, daemon 297. I checked the new prune and done-by-hand claims against prune.ts, `pruneRunWorktrees` and `closeRunsOfDoneTasks`. The merge-test wording rests on the reviewer's reading of `mergeRun`; I did not re-read it. I did not go through every section's Source claims again (Problem 4).
Left: Problem 4: the verify step should check each section's Source line against the code. Problem 5 (the notes): no edit to systemArchitecture.md or factory-design.md is needed. systemArchitecture.md has no docs or README mention, and the page documents behaviour the code already has. I did not diff the design doc against the code. The test summary line for the notes is: core 1109 passed (3 skipped), daemon 297 passed, web 402 passed. Problem 7: send-back at review was not driven live. The page matches `sendBack`, which starts a human fix round, but I did not run it.
Evidence: /Users/josh/.factory/runs/95/evidence/round-2/docs-links.log: link and README index check, exit 0.
/Users/josh/.factory/runs/95/evidence/round-2/round-2/pnpm-test-summary.log: `pnpm -r test` summary lines for web, core and daemon, exit 0. (The tool placed it under a doubled round-2 folder.)

Fix round 3 (failed verify), session 3fe84324-4804-49e9-8124-6540b6656fb0:
Changed: Nothing changed this round, so there is no new commit. The three failing tests are 5-second test timeouts caused by an overloaded machine, not by this change. The branch changes only docs/workflow.md, README.md and _memory/basicTruths/repoStructure.md, and none of those files is read by the failing tests.
Verified: The two failing integration files pass when run alone: adapter.integration.test.ts and concurrency.test.ts, 20 tests passed (failing-tests-isolated.log). Machine load average was 21 to 27 during these runs. Two full runs this round failed on different tests each time, always with `Test timed out in 5000ms`. The full `pnpm -r test` run failed on concurrency.test.ts, with the failing tests differing from the verify run. The core-only rerun failed on 2 adapter.integration tests and a credential-warning test in engine.test.ts. Web (402 tests) passed in the full run. The full run also showed an `ENOTEMPTY` cleanup error in a verify run. I did not weaken, skip, delete or re-time any test.
Left: `pnpm -r test` does not pass reliably while the load average is around 20. Rerun it on a quiet machine to get a clean pass. If it keeps timing out, raise `testTimeout` for the core tests or lower their parallelism. That touches unrelated test config, so I did not do it without your say-so.
Evidence: /Users/josh/.factory/runs/95/evidence/round-3/failing-tests-isolated.log: the two originally failing files run alone, 20 tests passed.
/Users/josh/.factory/runs/95/evidence/round-3/pnpm-test-full.log: full `pnpm -r test` run with one 5-second timeout in concurrency.test.ts (the saved exit code is grep's, not the test run's).
/Users/josh/.factory/runs/95/evidence/round-3/core-tests-rerun.log: core-only rerun with load averages, showing 3 different timeout failures.

Review of run 95 by opus: nothing blocks merging
The fix round addresses the round 1 blocking finding: the budgets section now matches schema.ts, with liveCheckUsd and maxFixRounds read only from factory.yml. The review-step, prune and merge-test wording are fixed too. Still open: the reason for not updating factory-design.md and the test summary line need to appear in the final summary, and the prune row overstates that resume is refused (a green wording issue).

Evidence for run 95: 11 pass, 3 fail
Failing: DoD 2, DoD 3, check 5
The review found nothing that blocks merging after 2 automatic fix rounds.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-98.2?run=95
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-15T20:44:11Z

---

executor: factory
run: 95
plan: waiting for approval

---

author: factory
created: 2026-12-15T20:47:13Z

---

executor: factory
run: 95
plan: approved by web

---

author: factory
created: 2026-12-15T20:47:15Z

---

executor: factory c7bf790-dirty
run: 95
starting: implement

---

author: factory
created: 2026-12-15T21:27:34Z

---

executor: factory
run: 95
blocked: verify
reason: the verify session did not return a valid report ([
  {
    "code": "custom",
    "path": [
      "walkthrough",
      0,
      "steps",
      0
    ],
    "message": "a walkthrough step needs exactly one of `frame` and `notObserved`"
  },
  {
    "code": "custom",
    "path": [
      "walkthrough",
      1,
      "steps",
      0
    ],
    "message": "a walkthrough step needs exactly one of `frame` and `notObserved`"
  },
  {
    "code": "custom",
    "path": [
      "walkthrough",
      5,
      "steps",
      0
    ],
    "message": "a walkthrough step needs exactly one of `frame` and `notObserved`"
  }
])

---

author: factory
created: 2026-12-19T05:02:22Z

---

executor: factory
run: 95
resumed by: web
from step: verify

---

author: factory
created: 2026-12-19T05:02:58Z

---

executor: factory
run: 95
blocked: verify
reason: failing tests listed in testRun.failures do not appear in the transcript: packages/daemon src/projects-sync.test.ts > factoryd project syncing > re-syncs when config.yml changes

---

author: factory
created: 2026-12-19T05:03:54Z

---

executor: factory
run: 95
resumed by: web
from step: verify

---

author: factory
created: 2026-12-19T06:22:42Z

---

executor: factory
run: 95
merged: e41595058be292de4cee25b8de0cc6928849c3ec
branch: feature/TASK-98
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 95 (branch factory/TASK-98.2-r1) into feature/TASK-98 as commit e41595058be292de4cee25b8de0cc6928849c3ec.

Round 1:
Changed: Added docs/workflow.md, a user guide to one run. It covers trigger, plan approval (including approving by moving the task to the active status), claim, worktree, implement, verify, review, fix rounds, evidence, approve and merge, send back, blocked runs, operator questions (web and `factory reply`), subtask feature branches and the opt-out label, concurrency, budgets, and what factory will not do. Each section ends with a Source line naming the files and symbols. README.md now lists the page between the docs-index markers. repoStructure.md now says docs/ holds workflow.md. No code changed.
Verified: Link check: every link in the page resolves, and the README markers and entry are intact (docs-links.log, exit 0). `pnpm -r test` passed (exit 0). The daemon package summary is 297 tests passed; I only saved the last 60 lines, so the other packages' summary lines are not in the log. Page content comes from two read-only code surveys by subagents, plus my own reading of trigger.ts, scheduling.ts, schema.ts, target-branch.ts, feature-merge.ts, operator-question.ts and the guard files. I grepped each symbol named in a Source line and fixed three that pointed at the wrong file. Defaults quoted come from schema.ts.
Left: 1. I did not run the live scratch-app check from the plan: `verify-factory` journey plan-to-review, `factory approve` and `factory reply` transcripts, and `--help` checks of the quoted commands. The verify step still needs to do it.
2. The ~/.claude bullet says what the code does, not what the task wording asks for. No guard is specific to ~/.claude. A hook denies file-tool writes outside the worktree, which includes ~/.claude, but it does not see Bash writes. Factory itself only reads `~/.claude.json`. If you want a stronger claim, that needs a code change.
3. A few things I found in the code that the page does not mention. The `review-blocks` status chip is unreachable, because a run with a still-blocking review shows as Ready. A run blocked at plan or base-sync cannot be Resumed. The `abort` and `retry` actions have no CLI command. The page states the second and third.
4. I made no design doc edit, because the page documents behaviour that already exists. I did not diff the design doc against the code. systemArchitecture.md needed no change, because it has no docs or README mention.

Round 2:
Changed: I edited docs/workflow.md to fix Problems 1, 2, 3 and 6 and the optional omission from the review, and committed. (1) The budgets table now says only `perRunUsd`, `perStepTurns` and `perStepMinutes` go under `budgets` in the global config.yml (a project's factory.yml can override them). `verify.liveCheckUsd` and `review.maxFixRounds` are read only from factory.yml. (2) The Backlog-folder check now lists implement, fix and verify, not review. The page also says the plan and review agents are read-only. (3) The `worktrees prune` row now says it removes the worktree and branch of aborted or blocked runs that ended more than the duration ago (default 7d). I confirmed in prune.ts and `pruneRunWorktrees` that it deletes the branch too, so a pruned blocked run cannot be resumed. (6) Merge-time tests now run if the target moved since the run branch last took it in (the sync before verify). Also added: moving a task to done by hand closes a run that is waiting for plan approval or review, without merging it.
Verified: The docs link check and the README index markers pass (round-2/docs-links.log, exit 0). `pnpm -r test` passes (exit 0): web 402 tests, core 1109 passed and 3 skipped, daemon 297. I checked the new prune and done-by-hand claims against prune.ts, `pruneRunWorktrees` and `closeRunsOfDoneTasks`. The merge-test wording rests on the reviewer's reading of `mergeRun`; I did not re-read it. I did not go through every section's Source claims again (Problem 4).
Left: Problem 4: the verify step should check each section's Source line against the code. Problem 5 (the notes): no edit to systemArchitecture.md or factory-design.md is needed. systemArchitecture.md has no docs or README mention, and the page documents behaviour the code already has. I did not diff the design doc against the code. The test summary line for the notes is: core 1109 passed (3 skipped), daemon 297 passed, web 402 passed. Problem 7: send-back at review was not driven live. The page matches `sendBack`, which starts a human fix round, but I did not run it.

Round 3:
Changed: Nothing changed this round, so there is no new commit. The three failing tests are 5-second test timeouts caused by an overloaded machine, not by this change. The branch changes only docs/workflow.md, README.md and _memory/basicTruths/repoStructure.md, and none of those files is read by the failing tests.
Verified: The two failing integration files pass when run alone: adapter.integration.test.ts and concurrency.test.ts, 20 tests passed (failing-tests-isolated.log). Machine load average was 21 to 27 during these runs. Two full runs this round failed on different tests each time, always with `Test timed out in 5000ms`. The full `pnpm -r test` run failed on concurrency.test.ts, with the failing tests differing from the verify run. The core-only rerun failed on 2 adapter.integration tests and a credential-warning test in engine.test.ts. Web (402 tests) passed in the full run. The full run also showed an `ENOTEMPTY` cleanup error in a verify run. I did not weaken, skip, delete or re-time any test.
Left: `pnpm -r test` does not pass reliably while the load average is around 20. Rerun it on a quiet machine to get a clean pass. If it keeps timing out, raise `testTimeout` for the core tests or lower their parallelism. That touches unrelated test config, so I did not do it without your say-so.

Review: nothing blocked merging. The fix round addresses the round 1 blocking finding: the budgets section now matches schema.ts, with liveCheckUsd and maxFixRounds read only from factory.yml. The review-step, prune and merge-test wording are fixed too. Still open: the reason for not updating factory-design.md and the test summary line need to appear in the final summary, and the prune row overstates that resume is refused (a green wording issue).
<!-- SECTION:FINAL_SUMMARY:END -->
