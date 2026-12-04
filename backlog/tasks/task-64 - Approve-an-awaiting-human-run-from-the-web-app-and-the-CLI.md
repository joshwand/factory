---
id: TASK-64
title: Approve an awaiting-human run from the web app and the CLI
status: Done
assignee:
  - '@claude'
created_date: '2026-12-04T01:18:16Z'
updated_date: '2026-12-04T02:35:51Z'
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
- [x] #1 The task page and the board card of an awaiting-human run have an Approve button, and 'factory approve <run-id>' approves from the CLI; both call an authenticated API route, and approving a run in any other state, or an unknown run, is refused with a clear error and changes nothing
- [x] #2 Approve records a decision with its time and actor, and the engine merges the run branch into base with a --no-ff merge commit built in a temporary worktree of the base tip
- [x] #3 When base has moved since the run branch was created, the engine copies the configured files, runs the project's setup commands and verify.tests in the temporary merge worktree, saves the output to the run's evidence folder, and advances base only when they pass
- [x] #4 The main checkout is fast-forwarded with git's own check: unrelated local edits do not block the merge; local edits to a file the merge changes, or a main checkout that is not on base, leave base unchanged
- [x] #5 A conflict, failing merge-time tests or a blocked fast-forward leaves the run awaiting the human, with the reason (conflicted files, the test log, or git's message) shown in the web app and printed by the CLI; approving again retries against the current base
- [x] #6 After the merge the engine checks the acceptance criteria and DoD items the evidence shows as passed, writes a final summary (run summary, review result, merge commit, merge-time test result when tests ran), sets the task done, commits the task file alone as 'Close TASK-N', removes the run's worktree and branch, and marks the run done
- [x] #7 A factoryd restart during the merge finishes it without a second merge commit or a second close commit
- [x] #8 The web app shows the merging state and the outcome live
- [x] #9 Tests against temporary repos cover a clean merge, a moved base with passing and with failing tests, a conflict, unrelated local edits, local edits to a merged file, a main checkout off base, and a restart mid-merge; daemon tests cover the route (success, wrong state, unknown run) and the CLI command
- [x] #10 Demonstrated end to end on a scratch project with the verify-factory skill, through the web app and the CLI, with screenshots
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## How to review

- Branch `task-64` (17 commits on top of main e51f887), checked out at a temporary worktree. Nothing is merged to main; only this review and its evidence are on main.
- Diff: `git diff main...task-64` (42 files, +3471 -108; about 1300 lines are tests).
- Run it: in a checkout of task-64, `pnpm -r build`, then `factory restart` so factoryd runs the branch. Approve a run awaiting you from its task page or board card, or with `factory approve <run-id>`.

## What changed for you

An awaiting-human run now has an **Approve** button on its board card and task page. Clicking it asks for confirmation:

![Approve button on the board card](../../_memory/knowledgeBase/evidence/TASK-64/s1-board-01-card-with-approve.png)
![Confirm step](../../_memory/knowledgeBase/evidence/TASK-64/s1-02-confirm-step.png)

Confirming merges the run branch into main with a merge commit, closes the task (ticks the criteria the evidence passed, writes a final summary, sets Done, commits the task file alone as "Close TASK-N") and removes the run's worktree and branch. The page shows the result:

![Merged outcome](../../_memory/knowledgeBase/evidence/TASK-64/s1-04-outcome.png)

`factory approve <run-id>` does the same from the terminal and waits for the outcome (example output: [CLI approve after base moved](../../_memory/knowledgeBase/evidence/TASK-64/s2-cli-approve-base-moved.txt)).

If main moved since the run branch was created, factory runs the project's setup and `verify.tests` on the merged result first, and only advances main when they pass ([test log](../../_memory/knowledgeBase/evidence/TASK-64/s2-merge-dir/attempt-1-tests.log)).

Your uncommitted edits in the main checkout no longer block a merge unless the merge changes the same file. When something does block it, the run comes back to you with the reason, and approving again retries:

![Refused: local edits](../../_memory/knowledgeBase/evidence/TASK-64/s3-refused-04-outcome.png)
![Refused: uncommitted edits left in the run worktree](../../_memory/knowledgeBase/evidence/TASK-64/item3-refuse-1-outcome.png)

After a merge the Diff section still shows the run's changes, read from the merge commit:

![Diff after merge](../../_memory/knowledgeBase/evidence/TASK-64/item2-task7-diff-section.png)

## Significant changes

- New run state `merging` and step role `merge`. New events `run.approved`, `run.mergeTested`, `run.merged`, `run.closeWritten`, `run.closed`. No store migration.
- `mergeRun` (core git module) no longer refuses a dirty main checkout; git's `--ff-only` check decides. It can run checks on the merged result in its temporary worktree and rebuilds when base moves meanwhile.
- The implement and fix steps now save their summary as step output (used for the final summary).
- `BacklogAdapter.checkItems` ticks criteria; `prepare.ts` exports `runSetupCommand`, which now takes an abort signal.
- API: `POST /api/runs/:id/approve` (optional body `{"actor": "web"|"cli"}`); run detail gains `merge`, run summaries gain `openQuestion`. The diff route serves a merged run from its merge commit after the branch is deleted.
- CLI: `factory approve`. `reply.ts`'s factoryd lookup moved to a shared `factoryd-client.ts`.
- Docs: design doc merge section rewritten with the 2026-12-03 decisions; systemArchitecture.md and repoStructure.md updated.

## Evidence per criterion

| Item | Result | How shown | Artifact |
|---|---|---|---|
| AC1 Approve button, `factory approve`, authenticated route, refusals change nothing | shown | Live web and CLI approves; route tests (success, 409 wrong state, 409 open question, 404, 503, 401) | screenshots above; [API refusals](../../_memory/knowledgeBase/evidence/TASK-64/api-approve-refusals-done-run-and-unknown-run.txt); `approve-routes.test.ts`, `approve.test.ts` |
| AC2 Decision with time and actor; --no-ff merge in a temporary worktree | shown | Merge commit with two parents; decision "approved by cli" | [git after approve](../../_memory/knowledgeBase/evidence/TASK-64/s1-git-01-after-approve.txt); [run detail](../../_memory/knowledgeBase/evidence/TASK-64/item1-run1-detail.txt); `merge.test.ts` |
| AC3 Setup and tests on the merged result when base moved | shown | Live CLI approve after a commit on main; tests for pass, fail, failing setup, not moved | [CLI output](../../_memory/knowledgeBase/evidence/TASK-64/s2-cli-approve-base-moved.txt), [setup log](../../_memory/knowledgeBase/evidence/TASK-64/s2-merge-dir/attempt-1-setup-01.log), [test log](../../_memory/knowledgeBase/evidence/TASK-64/s2-merge-dir/attempt-1-tests.log) |
| AC4 git's own fast-forward check | shown | Live: unrelated uncommitted edits stayed uncommitted; an edit to the merged file refused | [git after approve](../../_memory/knowledgeBase/evidence/TASK-64/s1-git-01-after-approve.txt); [refused CLI output](../../_memory/knowledgeBase/evidence/TASK-64/s3-cli-approve-refused.txt); `worktrees.test.ts` |
| AC5 Refusal leaves the run awaiting you, reason in web and CLI, re-approve retries | shown | Live local-changes and uncommitted-changes refusals, then successful re-approves; conflict, tests-failed, off-base and merge-failed in tests only | screenshots above; [re-approved](../../_memory/knowledgeBase/evidence/TASK-64/s3-reapprove-04-outcome.png), [merged after fix](../../_memory/knowledgeBase/evidence/TASK-64/item3-merge-1-outcome.png) |
| AC6 Close-out: tick passed items, final summary, Done, "Close TASK-N" alone, worktree removed, run done | shown | Live task after approve | [task after approve](../../_memory/knowledgeBase/evidence/TASK-64/s1-backlog-task-9-after.txt); [main log](../../_memory/knowledgeBase/evidence/TASK-64/item3-main-log-after-merge.txt) |
| AC7 Restart mid-merge makes one merge and one close commit | tests only | Restart after merge commit, after close-out writes, after close commit, during merge-time tests | `merge.test.ts` restart cases |
| AC8 Merging state and outcome live | shown | Polled page text during a live approve | [live sequence](../../_memory/knowledgeBase/evidence/TASK-64/s1-live-merge-status-sequence.json) |
| AC9 Tests for the listed cases | shown | All listed cases in `merge.test.ts` and `worktrees.test.ts`; route and CLI tests | test files above |
| AC10 End-to-end demo with verify-factory, web and CLI, screenshots | shown | Two demo rounds on scratch factoryds (Haiku, about $1.49 total) | this folder |
| DoD1 systemArchitecture.md and repoStructure.md | done | Updated on the branch | diff |
| DoD2 Design doc reconciled | done | Merge section rewritten | diff |
| DoD3 Narrow tests, then full run | done | `pnpm -r test` on task-64 at 4196dbf: core 574 passed and 3 skipped, daemon 198 passed, web 221 passed; build and typecheck clean | |

## Deviations, judgment calls and open questions

1. Approve is refused while the run has an unanswered agent question.
2. After the merge, close-out problems (a failed backlog write, an unreadable task) do not block the run; they go in the run's outcome and the CLI prints them. Blocking would invite a retry that merges twice.
3. Approve does not jump ahead of a run that is already working (concurrency 1). The page says it is waiting for the current run.
4. The verify-factory skill's scratch launch is broken on main (pre-existing since TASK-12): it writes the same model for implement and review, which the config check refuses, and its 12-turn cap is too low for Haiku. Both demos worked around it in a copy. Separate task, or fix here?
5. The Decisions list shows the actor only inside the comment text ("approved by cli"); there is no separate actor field.

## Independent review

Opus read the diff. It found no double merge and no harm to the main checkout's uncommitted edits. Its findings and what was done:
1. Some merge errors blocked the approved run, and Retry would restart the task: fixed, they are now a `merge-failed` refusal and base moving before the fast-forward triggers a rebuild.
2. The merge step ignored engine stop: fixed, commands are killed, the temporary worktree removed, leftovers cleaned at start.
3. Uncommitted work in the run worktree was dropped: fixed, `uncommitted-changes` refusal (shown live).
4. A crash after the fast-forward recorded tests as not run: fixed with `run.mergeTested`.
5. A narrow case could make a second close commit: fixed, `run.closeWritten` is recorded after writes are attempted.
6. The web and engine used different open-question rules: fixed, one shared function.
7. CLI wait shorter than one test timeout, no tolerance for a brief factoryd outage, close-out problems not printed, stale merge panel, final summary only covering the last round: all fixed.
8. Re-declared constants, literals at call sites, two stray whitespace edits, copied numbering logic: fixed.
The live demo added: CLI approvals recorded as web (fixed) and the Diff section error after a merge (fixed).

## Diff summary

- core git (`worktrees.ts`): merge with git's fast-forward check, merge-time check hook and rebuild, uncommitted-change and stale-worktree helpers, diff from a merge commit.
- core engine (`engine.ts`, `merge.ts`, `constants.ts`, `prepare.ts`, `open-questions.ts`): approveRun, the merge step, close-out, restart safety, stop handling.
- core backlog and store: `checkItems`, step output reads.
- daemon: approve route, actor body, run detail `merge`, merged-run diff, `factory approve`, shared factoryd client, wiring.
- web: `ApproveActions.tsx` (button, confirm, merging state, outcome), board card and task page wiring, run constants, diff kept after merge.
- docs: design doc, systemArchitecture.md, repoStructure.md.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Approve now works from the web app (button with a confirm step on the task page and board card) and from 'factory approve <run-id>', which waits and prints the outcome. RunEngine.approveRun moves an awaiting-human run with no open question to a new merging state; the merge step builds a --no-ff merge in a temporary worktree, runs setup and verify.tests on the merged result when base moved since the branch was created, and advances base with git's own fast-forward check so unrelated uncommitted edits do not block. Refusals (conflict, tests-failed, main-not-on-base, local-changes, uncommitted-changes, merge-failed) return the run to awaiting-human with the reason. After a merge the engine ticks criteria the evidence passed, writes a final summary, sets the task done, commits the task file alone as 'Close TASK-N', and removes the worktree and branch; progress events keep a restart from merging or closing twice. Built by two Sonnet agents, reviewed by Opus, fixed by a third agent; two live demos on scratch factoryds (about $1.49 on Haiku). User approved; merged to main as 42ae04e (git merge --no-ff task-64). pnpm -r test on merged main: core 574 passed and 3 skipped, daemon 198, web 221, exit 0.

Accepted judgment calls: approve is refused while an agent question is open; close-out problems after a merge go in the run outcome rather than blocking. Restart mid-merge and the conflict, tests-failed and off-base refusals are covered by tests only. The verify-factory skill's scratch launch is broken (same model for implement and review, 12-turn cap too low for Haiku), filed separately.
<!-- SECTION:FINAL_SUMMARY:END -->
