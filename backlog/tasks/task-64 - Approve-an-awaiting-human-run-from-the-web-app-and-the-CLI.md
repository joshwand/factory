---
id: TASK-64
title: Approve an awaiting-human run from the web app and the CLI
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-04T01:18:16Z'
updated_date: '2026-12-04T01:18:57Z'
labels:
  - m2
  - engine
  - web
dependencies:
  - TASK-14
  - TASK-58
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 55000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Every approval is typed to the main session, which merges by hand with git merge --no-ff, runs the tests and closes the task. This task lets the user approve from the web app or the factory CLI and has the engine do the merge and close-out (design section 6, merge step). It is carved out of TASK-31 (approve, send back and abort) and TASK-20 (web buttons) so it does not wait for TASK-30's sync step.

Scope decisions (Josh, 2026-12-03):
- When base has moved since the run branch was created, the engine runs the project's setup and test commands on the merged result in the temporary merge worktree and advances base only when they pass. TASK-30 later adds the sync before verify; this check still covers base moving between verify and approve.
- The main checkout is fast-forwarded using git's own check: local edits block only when the merge changes a file that has local edits. This replaces the design's 'only when clean' rule, because the main checkout always has uncommitted backlog edits (auto_commit is false).
- After setting the task Done the engine commits the task file alone in the main checkout as 'Close TASK-N'.
- Built by the main session with subagents, not by a factory run.

core's mergeRun (packages/core/src/git/worktrees.ts, TASK-6) already builds the merge in a temporary worktree and fast-forwards the main checkout, but nothing calls it yet and it refuses any dirty checkout.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The task page and the board card of an awaiting-human run have an Approve button, and 'factory approve <run-id>' approves from the CLI; both call an authenticated API route, and approving a run in any other state, or an unknown run, is refused with a clear error and changes nothing
- [ ] #2 Approve records a decision with its time and actor, and the engine merges the run branch into base with a --no-ff merge commit built in a temporary worktree of the base tip
- [ ] #3 When base has moved since the run branch was created, the engine copies the configured files, runs the project's setup commands and verify.tests in the temporary merge worktree, saves the output to the run's evidence folder, and advances base only when they pass
- [ ] #4 The main checkout is fast-forwarded with git's own check: unrelated local edits do not block the merge; local edits to a file the merge changes, or a main checkout that is not on base, leave base unchanged
- [ ] #5 A conflict, failing merge-time tests or a blocked fast-forward leaves the run awaiting the human, with the reason (conflicted files, the test log, or git's message) shown in the web app and printed by the CLI; approving again retries against the current base
- [ ] #6 After the merge the engine checks the acceptance criteria and DoD items the evidence shows as passed, writes a final summary (run summary, review result, merge commit, merge-time test result when tests ran), sets the task done, commits the task file alone as 'Close TASK-N', removes the run's worktree and branch, and marks the run done
- [ ] #7 A factoryd restart during the merge finishes it without a second merge commit or a second close commit
- [ ] #8 The web app shows the merging state and the outcome live
- [ ] #9 Tests against temporary repos cover a clean merge, a moved base with passing and with failing tests, a conflict, unrelated local edits, local edits to a merged file, a main checkout off base, and a restart mid-merge; daemon tests cover the route (success, wrong state, unknown run) and the CLI command
- [ ] #10 Demonstrated end to end on a scratch project with the verify-factory skill, through the web app and the CLI, with screenshots
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Verification plan

Build: two Sonnet agents in worktrees, run at the same time against a fixed interface. Agent A owns packages/core (mergeRun change, RunEngine.approveRun, merge step, close-out). Agent B owns packages/daemon and packages/web (route, CLI, buttons, live state). The main session merges both into branch task-64, reviews the result with an Opus reviewer, and demonstrates it with the verify-factory skill.

Interface between them:
- RUN_STATE.merging = "merging", resumable after a restart.
- RunEngine.approveRun(runId, actor): Promise<void>. It throws ApproveError with code not-found, stopping or not-awaiting-human. On success it records an approve decision, sets the run to merging, and kicks the engine. The merge runs in the engine loop as a step with role merge.
- The merge step saves its result on its step row the way review does: {status: merged, mergeSha, closeSha, testsRan, testLog?} or {status: refused, reason: conflict | tests-failed | main-not-on-base | local-changes, detail, files?, testLog?}. testLog is a path relative to the run's evidence folder. After a refusal the run goes back to awaiting-human.

Criteria and how each is shown:
- AC1 (buttons, CLI, route, refusals): daemon route tests for success, wrong state and unknown run; a CLI test; web component tests; screenshots from the demo.
- AC2 (decision and --no-ff merge in a temporary worktree): an engine test asserting the decision row, a merge commit with two parents, and the main checkout untouched until the fast-forward.
- AC3 (tests when base moved): temporary-repo tests where base moved with passing and with failing verify.tests, checking the evidence log file and that base did not move on failure; a test that tests do not run when base has not moved.
- AC4 (git's own fast-forward check): mergeRun tests with unrelated local edits (merges), local edits to a merged file (refused, base unchanged) and a checkout off base (refused).
- AC5 (refusal reasons shown, re-approve retries): engine tests for each refusal reason leaving the run awaiting-human; a test that approving again after the base changes merges; web shows the reason (component test and screenshot); CLI prints it (test).
- AC6 (close-out): an engine test checking that passed criteria are ticked and failed ones are not, the final summary text, task status done, a 'Close TASK-N' commit containing only the task file, worktree and branch gone, run done.
- AC7 (restart mid-merge): engine tests stopping after the merge commit and after the close commit, then restarting: exactly one merge commit and one close commit.
- AC8 (live merging state and outcome): web lib test for the merging state, and a screenshot sequence from the demo.
- AC9 (tests): the tests above; test names listed in the notes.
- AC10 (end-to-end demo): verify-factory skill on a scratch project: approve one run from the web app and one from the CLI, plus one refused approve; screenshots and CLI output saved.
- DoD1: update systemArchitecture.md and repoStructure.md.
- DoD2: update the design doc merge step (dirty-checkout rule, merge-time tests, close commit).
- DoD3: narrow tests while working, then pnpm -r test once on the merged branch; summary line in the notes.

Edge cases: the task was edited or deleted before approve; approving twice quickly; the evidence has no stored results; the task is already done (TASK-54 closes runs whose task reaches done); a waiting pending-merge ref from an earlier attempt; branch already merged (up-to-date).

Regression checks: abort and retry of blocked runs, reply, the TASK-54 close-on-done watcher, factory restart's mid-flight check, pnpm -r test.
<!-- SECTION:PLAN:END -->
