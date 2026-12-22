---
id: TASK-136
title: >-
  Run refused at merge for a conflict should offer a "Resolve merge conflicts"
  fix round with an optional comment
status: Done
assignee:
  - '@factory'
created_date: '2026-12-21T08:24:21Z'
updated_date: '2026-12-22T09:03:50Z'
labels:
  - engine
  - web
dependencies: []
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 145000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
When the operator clicks Approve and the merge into base hits a conflict, the engine refuses the merge and returns the run to awaiting-human with the reason (see "merge" in the design). The only ways forward today are Send back, which starts a fix round whose agent has no conflict in its worktree to work on, or resolving the conflict by hand outside factory. Base can move after the run's last sync (TASK-30), so this happens in normal use, most often when several runs finish close together.

The sync step already handles the same situation mid-run: it merges base into the run branch, leaves the conflict markers in the worktree and starts a fix round with source `conflict` whose note lists the conflicted files (design, "sync"; TASK-30, TASK-122.4). The operator should be able to start that same kind of round from the refused run with one button, and add guidance when they know how the two sides should be combined (for example "keep both handlers; the new one replaces the retry logic").
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A run returned to awaiting-human because its merge hit a conflict should show a "Resolve merge conflicts" button on the task page; runs refused for other reasons (failing tests, off base, local changes) should not show it
- [x] #2 The button should open an optional comment field, and submitting with or without a comment should start a fix round
- [ ] #3 The round should start with the current base tip merged into the run branch and the conflict markers left in the worktree, so the fix agent resolves the same conflict the merge refused on
- [x] #4 The fix prompt should list the conflicted files, and should include the operator's comment as an operator statement when one was given
- [x] #5 The round should be recorded with the conflict fix source and the operator as the one who started it, and should not count against review.maxFixRounds
- [ ] #6 After the round, the run should go through verify and review as any conflict fix round does, and approving again should merge against the then-current base tip
- [ ] #7 The same action should be available through the HTTP API and the factory CLI
- [x] #8 Tests should cover: the button appears only for a conflict refusal; a round with and without a comment; the conflicted files and comment reach the prompt; the round does not use up an automatic fix round
- [x] #9 The design document should describe the action in the merge and web app sections
- [x] #10 A merge refused for a conflict should not start a round on its own; the run should wait in awaiting-human until the operator chooses an action
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 109 verification plan

### Implementation plan

## Findings that shape the design

- On a refused merge (`returnRefusedMerge`, engine.ts ~2893) the run goes back to `awaiting-human`. The run branch has not had base merged into it (`mergeRun` builds the merge in a temporary worktree), so the worktree has no conflict. That is why Send back gives the fix agent nothing to resolve.
- The sync step already does the rest. `doSync` (engine.ts ~768) merges base with `mergeBaseIntoBranch` (`git/sync.ts`) and moves `runs.base_sha`. `sync()` starts the round with `startRound(runId, "fix", {source: FIX_SOURCE.conflict, own: [factoryFixNoteRow(FIX_SOURCE.conflict, conflictFixText(...))]})`. The next sync runs `checkConflictResolved`, which blocks the run unless the merge is committed and no markers remain. `review.maxFixRounds` counts only `review` and `verify` rounds (engine.ts ~866), so a conflict round is already free.
- `startRound` accepts an `awaiting-human` run, refuses a run with an open question or a running step, and every round runs sync before verify (`runRound`, engine.ts ~672).
- `checkConflictResolved` takes the conflicted file list from the sync output of round `run.round - 1`. In the new flow that previous round is the refused-merge round and has no conflicted sync output, so the files must be stored where the check can read them (step 3).
- There is no `factory send-back` command today. The CLI needs a new command modelled on `reply.ts` and `approve.ts`.
- `threadsFor` returns nothing for a run with no `should` rows, and the fix prompt skips the operator's statements for the send-back round, so the comment is also passed to the round as `comment` (as `sendBack` does).
- Board card (new in this version): `TaskCard.tsx` renders `ApproveAction` with `run.id`, `run.state` and `run.openQuestion`. The board's `RunSummary` has no merge output and no steps, but it has `status`, which the engine computes in `run-status.ts` line 84-89 from the newest merge step of the current round: `{kind: "merge-refused", reason}` where `reason` is the refusal code (`conflict`, `tests-failed`, ...). The board can therefore decide from `run.status` alone. `ApproveAction` there has no `onDone`; the board refreshes from the stream, so the new component needs no reload callback either (its `onDone` stays optional).
- Entry points: web task page, web board card, `POST /api/runs/:id/resolve-conflicts`, the CLI. No Backlog hand move reaches this state, and no shared handler changes: `startRound`, sync and send-back behave as before. The NeedsYou list shares the board's run summaries but has no action buttons and is not changed.

## Steps (in order, each testable on its own)

1. **Constants** (`core/src/engine/constants.ts`). Add `RESOLVE_CONFLICTS_ERROR_CODE` (`notFound`, `notConflicted`, `openQuestion`, `busy`, `mergeFailed`, `stopping`), `RUN_CONFLICT_RESOLVE_EVENT = "run.conflictResolveRequested"`, `OPERATOR_RESOLVE_CONFLICTS_TITLE(round)`, `OPERATOR_RESOLVE_CONFLICTS_SOURCE`, `conflictResolveComment(runId, actor, round, files, comment?)` for the task comment, and constant text for the prompt's guidance label. Export them from core's index, as the send-back constants are.

2. **Prompt text** (`core/src/engine/sync.ts`, `fix.ts`).
   - Add a `conflictFixText` variant or parameter saying factory's merge into the target was refused on these files and the merge is now in progress in the worktree. It lists the files and keeps the resolve-and-`git commit --no-edit` instructions.
   - In `buildFixPrompt`, for source `conflict` with a comment, print the comment under a label such as "Operator's guidance on combining the two sides:". Leave this round's operator statements out of the threads section, as is done for `human` (`skipOperatorRound`), so the comment is not shown twice.
   - Do not change the prompts of rounds started by sync.

3. **Engine method** `RunEngine.resolveMergeConflicts(runId, comment, actor)` and `ResolveConflictsError` (engine.ts, next to `sendBack`).
   - Refuse with `stopping` while the engine is stopping; `notFound` for an unknown run.
   - Refuse with `notConflicted` unless the run is `awaiting-human` and its newest step is the `merge` step with a done output of status `refused` and reason `conflict` (the newest step, not just the latest merge output, because the output stays after a later round).
   - Refuse with `openQuestion` when `hasReplyableQuestion` is true.
   - Keep an in-memory set of run ids in progress; a second concurrent call gets `busy`.
   - In the run worktree: if a merge is already in progress with unmerged paths (an earlier attempt that crashed before the round started), reuse its files. Otherwise call `mergeBaseIntoBranch({worktreePath, targetBranch: this.targetOf(run, ctx), message: syncMergeMessage(...)})`. A thrown git error becomes `mergeFailed` with git's message, and the worktree stays as it was.
   - Result `conflict`: in one transaction update `base_sha` to the tip and append `syncMerged` for the new round (as `doSync` does); append `RUN_CONFLICT_RESOLVE_EVENT` with `{runId, actor, round, to, files, comment?}`; call `startRound(runId, "fix", {source: FIX_SOURCE.conflict, own: [factoryFixNoteRow(conflict, text)], comment})`; store the comment as a `note` statement authored `operator` at the new round (as `sendBack` does at engine.ts ~2688). Map `RoundError` to `notConflicted` or `busy`. After the transaction, comment on the task (`conflictResolveComment`; a failure is logged and ignored) and `kick()`.
   - Result `merged` or `unchanged` (no conflict any more): update `base_sha`, append `syncMerged`, `startRound(runId, "verify")`, and comment on the task that the merge was clean and the run is being verified again. The comment is still recorded in the event.
   - `checkConflictResolved`: take the file list from the previous round's sync output when it has one, otherwise from the `RUN_CONFLICT_RESOLVE_EVENT` of the current round, so the marker check covers the same files.

4. **HTTP** (`daemon/src/http/api-routes.ts`, `server.ts`, `factoryd.ts`).
   - Add `POST /api/runs/:id/resolve-conflicts`. Read the body with `readOptionalJsonBody`; optional `text` (string, up to 64 KiB, otherwise 400 `bad-request`) and optional `actor` via `approveActor`. Return `runDetail`.
   - Status map: `not-found` 404; `not-conflicted`, `open-question`, `busy`, `merge-failed` 409; `stopping` 503. No engine gives 503 `unavailable`.
   - Add a `resolveConflicts` dependency and option, wired in `factoryd.ts` like `sendBack`.

5. **CLI** (new `daemon/src/resolve-conflicts.ts`, registered in `cli.ts` help and switch). `factory resolve-conflicts <run-id> [comment...]`, with a lone `-` reading the comment from stdin (as `reply` does). Post `{text?, actor: "cli"}` through `factoryd-client`. On success print `started a merge conflict fix round for run N (round R); the run resumes`. On a non-2xx answer print the API's message and exit non-zero.

6. **Web** (`packages/web/src`).
   - `lib/api.ts`: add `"resolve-conflicts"` to `RunAction`, allow the body `{text?: string}`.
   - `lib/runs.ts`: add two predicates.
     - `canResolveConflicts(state, openQuestion, merge, steps)` for the task page: true only when the state is `awaiting-human`, there is no open question, the newest step is `merge`, and its output is refused with reason `conflict`.
     - `canResolveConflictsFromStatus(state, openQuestion, status)` for the board card: true only when the state is `awaiting-human`, there is no open question, and `status` is `{kind: "merge-refused", reason: "conflict"}`.
     - Name the `conflict` reason and the `merge-refused` kind with constants. Add the new error codes.
   - New `components/ResolveConflictsAction.tsx` (modelled on `SendBackBox`), taking `runId`, `visible` (already decided by the caller) and optional `onDone`. A "Resolve merge conflicts" button opens a form with an optional "Guidance for combining the two sides (optional)" textarea, a submit button and Cancel. Submit is enabled when blank. Ctrl or Cmd+Enter submits. It shows a working state and an outcome line, and a refusal message by error code (`not-conflicted` reads as no longer waiting on a conflict; `open-question`; payload too large; `merge-failed` with the server's text). The same component is used on both pages.
   - `TaskPage.tsx`: render it beside `ApproveAction` and `ReviewActions`, using `canResolveConflicts(... runData.data.merge, steps)`, with `onDone` reloading the run. `MergeStatus` already shows the refusal and files above it.
   - `TaskCard.tsx`: render it after `ApproveAction`, using `canResolveConflictsFromStatus(run.state, run.openQuestion === true, run.status)`. The form opens inline in the card; the card layout must not overflow (reuse the send-back form classes and check a narrow column in the screenshot). Clicking the button or typing in the box must not follow the card's task link (the button sits outside the `Link`, so no change is expected; the test asserts it).
   - `styles.css`: reuse the send-back form classes; add only a small rule if the card needs one.

7. **Tests** (see the verification plan for what each asserts).
   - core: new tests in `merge.test.ts` or a new `resolve-conflicts.test.ts` using the real git repo harness (`awaitingRun`, `approveAndWait`), plus `fix.test.ts` for the prompt.
   - daemon: a route test beside `approve-routes.test.ts` and a CLI test beside `reply.test.ts`.
   - web: a component test beside `ReviewActions.test.tsx`, a `TaskCard` test for the board button, and `lib.test.ts` cases for both predicates.

8. **Docs**.
   - `_memory/knowledgeBase/designs/factory-design.md`: in the merge section (~line 456) say a conflict refusal offers Resolve merge conflicts; describe the merge into the worktree, the `conflict` fix round, the optional operator comment, the not-counted rule, the clean-merge fallback and that approving again merges against the new tip. In the web app section (~line 1034) list the button next to Send back on the task page and next to Approve on the board card. In sync (~line 341-348) mention the operator can start the conflict round too. Record the rejected alternative (a sync-only round first, then a conflict round) and the no-decision-row choice.
   - `_memory/basicTruths/systemArchitecture.md`: add to "Approve and merge" and the HTTP route list the method, error codes, event, route, CLI command and component.
   - `_memory/basicTruths/repoStructure.md`: add `resolve-conflicts.ts` and `ResolveConflictsAction.tsx`.

9. Run the narrow tests per package, then `pnpm -r test` once at the end and paste the summary line in the task notes.

### Verification plan

### Automated checks

- **Criterion 1 (button only for a conflict refusal, task page and board card).** Unit tests for `canResolveConflicts` (task page) and `canResolveConflictsFromStatus` (board card): shown for awaiting-human with a refused `conflict` merge; hidden for refusals `tests-failed`, `main-not-on-base`, `local-changes`, `uncommitted-changes`, `merge-failed` and `target-checked-out`; hidden for a merged run, a later round whose newest step is not merge, an open question, other run states, and a status of another kind (`ready`, `working`, `review-blocks`). Component tests render `TaskPage` and `TaskCard` and assert the button is present or absent. An engine test asserts `resolveMergeConflicts` throws `not-conflicted` for a `tests-failed` refusal and changes nothing.
- **Criterion 2 (optional comment).** Component test (task page and card): the button opens the form, submit works with an empty box and with text and posts `{}` or `{text}`, Cancel closes it without a request, a refusal keeps the text and shows a message by code, and interacting with the card's form does not navigate. Route test: the body may be empty, `{}` or `{text}`; a non-string `text` gets 400.
- **Criterion 3 (merge into the worktree, markers left).** Engine test with a real git repo: base is edited after the run's last sync, Approve is refused for a conflict, then the action runs. It asserts the run branch's `MERGE_HEAD` is the current base tip, `git diff --diff-filter=U` lists the same files the refusal listed, the markers are in the file, `base_sha` equals the tip and the run is in the fix state at round N+1. A second case moves base again between the refusal and the click and asserts the new files and tip are used. Further cases: a merge already in progress is reused without a second merge; a clean merge starts a verify round; a git failure gives `merge-failed` and no round.
- **Criterion 4 (prompt).** `fix.test.ts` and an engine test with a recording runner assert the fix prompt contains `## Merge conflict to resolve`, each conflicted file, and the operator's comment under its label exactly once. A no-comment round has no guidance label. An operator `note` statement with the comment exists at the new round, and is absent with no comment.
- **Criterion 5 (source, actor, not counted).** Assertions that the `run.roundStarted` event has `fix.source === "conflict"`, the `run.conflictResolveRequested` event has the actor (`web` and `cli` cases), the task comment names the actor, `GET /api/runs/:id` shows the fix step with `fixSource: "conflict"`, and a run with `review.maxFixRounds: 0` (and one at its limit) still starts the round, with the automatic count unchanged.
- **Criterion 6 (verify and review, merge again).** An engine test continues the run with a fake runner that resolves and commits the merge: the round runs fix, sync, verify, review and evidence and returns to awaiting-human; the sync step output is `unchanged`; `checkConflictResolved` still blocks when markers remain, using the files from the new event; approving again merges against a base tip that moved a second time (merge-time tests run). Also observed live.
- **Criterion 7 (API and CLI).** Route tests: 200 with run detail, 404 unknown run, 409 for `not-conflicted`, `open-question` and `busy`, 503 `stopping` and 503 without an engine, 403 without Origin, 401 without token. CLI tests with a fake factoryd: it posts `{actor: "cli"}` with and without a comment, reads the comment from stdin for `-`, rejects a bad run id with usage, prints the API's error and exits non-zero on a non-2xx answer, and appears in `factory help`. Also exercised live.
- **Criterion 8 (test coverage).** The tests above cover it. I will also read that the "does not use up an automatic fix round" test asserts the count and a run with `maxFixRounds` at its limit.
- **Criterion 10 (no round on its own).** An engine test approves a run whose merge is refused for a conflict, waits for the engine to go idle, and asserts the run is `awaiting-human`, the round is unchanged, the worktree has no `MERGE_HEAD`, and no `run.conflictResolveRequested` or new `roundStarted` event exists.

### Live check in the running app

Use the `verify-factory` skill (`launch.sh`, `drive.py snap` and `api`, `cleanup.sh`) with the plain agent task from `seed-agent-task.sh plain`. After the agent reaches awaiting-human, use plain git in the scratch project to commit a change to the same line of `hello.txt` on `main`. Cost: about $0.25 for the first run and about $0.25 for each fix round, so about $0.8 for one task-page round with a comment, one board-card round, and one CLI round on further seeded tasks. That is under the $2 allowance.

- Approve in the web app and capture the "Not merged: The merge conflicts with the target branch" block with the "Resolve merge conflicts" button next to Send back, and the board card for the same run showing the button next to Approve (screenshot of the board, including a narrow column).
- Open the box on the task page and capture it. Submit with a comment, then capture the fix step labelled merge conflict, and read the saved prompt or transcript to see the files and the comment.
- On a second seeded run, use the board card button with a blank box and capture the card moving to a working state.
- Check side effects: `git -C <worktree> log --oneline` shows the merge commit with base's tip, the store has the `run.conflictResolveRequested` and `run.roundStarted` events, and the Backlog task has the new comment.
- After the round reaches awaiting-human, Approve and see the run merge and finish.
- Repeat on a third run with `factory resolve-conflicts <run-id>` (no comment), and run it against a run with a test refusal or in another state to see the one-line error.
- Capture a run refused for another reason if one is cheap to create (main checkout off base), on both the task page and the board card, to show no button. Re-check that Send back, Approve and Abort still work on a non-conflict awaiting-human run.

### Nearby features to re-check

Sync conflicts mid-run (existing `engine.test.ts` conflict cases still pass), Send back on a refused run, `factory approve` output for a refused conflict, the run detail `merge` field, the task page for a merged run, the board card's Approve button and the NeedsYou list.

### Documentation items

- **Definition of done 1.** Read `systemArchitecture.md` and `repoStructure.md` in the diff and confirm the new method, route, command, event and components are listed, or that the diff states why not.
- **Definition of done 2.** Read the design document diff: the merge section, the web app section (task page and board card) and the sync paragraph describe the action; the clean-merge fallback and the no-decision-row choice are written down with the rejected alternative.
- **Definition of done 3.** Run the narrow package tests while working, then `pnpm -r test` once at the end and paste the summary line in the task notes.

### Scenarios

1. Conflict refusal then Resolve with a comment
   - One-line spec: The operator approves, the merge conflicts, and Resolve merge conflicts with guidance starts a conflict fix round.
   - Steps:
     1. Run reaches awaiting-human; commit a conflicting change to the same lines on base in the scratch project
     2. Click Approve then Confirm approve; the task page shows Not merged with the conflict reason, the conflicted files and a Resolve merge conflicts button next to Send back
     3. Click Resolve merge conflicts; an optional guidance box opens with a submit button and Cancel
     4. Type guidance such as keep both handlers, submit; the box closes and the page shows the run in the fix state
     5. The run's worktree has the base tip merged with conflict markers in the files; the fix step is labelled merge conflict
     6. The fix prompt lists the conflicted files and shows the guidance once
     7. After the round the run reaches awaiting-human again, with no extra automatic round counted
     8. Approve again; the run merges against the current base tip and closes
2. Resolve with no comment
   - One-line spec: Submitting an empty box starts the round without guidance.
   - Steps:
     1. From a conflict-refused run, open the box and submit it blank
     2. A conflict fix round starts and the prompt has the files but no guidance label
     3. No operator note statement is created
3. Board card button
   - One-line spec: A conflict-refused run's board card offers the same action next to Approve.
   - Steps:
     1. With a conflict-refused run, open the board; the card shows Resolve merge conflicts next to Approve
     2. Click it; the guidance box opens inside the card without navigating to the task page and without overflowing the column
     3. Submit blank or with text; the card changes to the working state and a conflict fix round exists
     4. A card for a run refused for another reason, or in another state, shows no Resolve merge conflicts button
4. Cancel the box
   - One-line spec: Cancel closes the form without starting anything.
   - Steps:
     1. Open the box, type text, click Cancel
     2. The run stays awaiting-human, still showing the refusal and the button
     3. No round, event or task comment is added
5. Refusal for another reason
   - One-line spec: The button is absent when the merge was refused for something other than a conflict.
   - Steps:
     1. Refuse a merge for tests-failed, main-not-on-base or local-changes
     2. The refusal block on the task page and the board card show their reason and no Resolve merge conflicts button
     3. POST /api/runs/:id/resolve-conflicts on that run answers 409 not-conflicted and changes nothing
6. No automatic start
   - One-line spec: A conflict refusal alone starts no round.
   - Steps:
     1. Approve a run whose merge conflicts
     2. Wait for the engine to settle; the run stays awaiting-human at the same round with no merge in progress in the worktree
7. CLI and API
   - One-line spec: The same action works from the CLI and HTTP.
   - Steps:
     1. factory resolve-conflicts <run-id> with no comment starts the round and prints the round number
     2. factory resolve-conflicts <run-id> with comment words, and with - reading stdin, store the comment
     3. POST /api/runs/:id/resolve-conflicts with an actor of cli is recorded in the event; a missing Origin gets 403
     4. A second call on the same run (round already started) answers 409 not-conflicted
     5. An unknown run id answers 404 and a non-numeric id prints usage
     6. A run with an open agent question answers 409 open-question
8. Base moves again or the conflict has gone
   - One-line spec: The action uses the current base tip, and a clean merge starts verification instead.
   - Steps:
     1. After the refusal, add another commit on base touching other files; click Resolve; the merge includes the newest tip and base_sha equals it
     2. After the refusal, make base's change disappear so the merge is clean; click Resolve; a verify round starts with a task comment saying the merge was clean
     3. A fix agent that leaves markers or does not commit the merge blocks the run at sync, naming the files
9. Double click
   - One-line spec: Two quick requests start one round.
   - Steps:
     1. Send two resolve-conflicts requests at once
     2. One succeeds and the other gets 409 busy or not-conflicted; only one merge and one round exist

### Expected methods

- AC 1: observed
- AC 2: observed
- AC 3: test
- AC 4: test
- AC 5: test
- AC 6: observed
- AC 7: observed
- AC 8: test
- AC 9: read
- AC 10: test
- DoD 1: read
- DoD 2: read
- DoD 3: test

<!-- factory:end run 109 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 822c6140-c4ad-4028-a647-a62b639d7044:
Changed: Core: new RunEngine.resolveMergeConflicts and ResolveConflictsError. It merges the target tip into the run worktree, leaves the markers, moves base_sha, appends run.conflictResolveRequested and starts a conflict fix round. The round isn't counted against maxFixRounds. A non-blank comment becomes an operator note and shows in the fix prompt under "Operator's guidance on combining the two sides:". A clean merge starts a verify round, and an in-progress merge is reused. checkConflictResolved reads the files from the new event when the previous sync output lists none. Daemon: POST /api/runs/:id/resolve-conflicts, wired through server.ts and factoryd.ts, and a new `factory resolve-conflicts <run-id> [comment...]` command. Web: ResolveConflictsAction on the task page and on the board card, driven by canResolveConflicts and canResolveConflictsFromStatus. Docs: design doc (merge, web app and sync sections, including the rejected alternative and the no-decision-row choice), systemArchitecture.md and repoStructure.md. Everything is committed on the branch.
Verified: Build and typecheck passed (exit 0). Core tests passed (1426 passed, 4 skipped), including 10 new real-git cases in merge.test.ts, 2 new conflict-flow tests in engine.test.ts and a prompt test in fix.test.ts. Web tests passed (438 passed). Daemon tests passed 319 of 320 on the combined run. The one failure was `projects-sync > re-syncs when config.yml changes`, a timing test unrelated to this change. It passed when rerun alone, but I did not check it on the base commit. I never got one `pnpm -r test` run to finish (it was interrupted twice), so the package runs above stand in for it. I did not run the live scratch-factoryd check, as the instructions leave that to the verify step. The `factory help` listing was seen in the built CLI output, not asserted in a test.
Left: The live check in a scratch factoryd (task page and board card buttons, a narrow-column screenshot, the CLI run, a non-conflict refusal) has not been done and is left for the verify step. The single-command `pnpm -r test` run is still unconfirmed. Oversized request bodies get 413 from the body reader rather than the 400 the plan listed. The web app shows the "too long" message for either status.
Evidence: build-and-typecheck.log: pnpm -r build and pnpm -r typecheck, exit 0
core-tests.log: core package tests, exit 0 (1426 passed, 4 skipped)
web-daemon-tests.log: web and daemon package tests, exit 1 (web 438 passed; daemon 319 passed, 1 timing flake in projects-sync)
daemon-projects-sync-rerun.log: projects-sync.test.ts rerun alone, exit 0

Review of run 109 by opus: nothing blocks merging
The diff meets the acceptance criteria in substance: the engine action, route, CLI, the task page and board card UI, and the docs are all present, and verify observed the main flow live. Two yellow issues remain. A refusal raised after the git merge has run leaves a merge in progress in the worktree, and the test for 'does not use up an automatic fix round' cannot fail. The green items are a resolved but uncommitted merge that can never be reused, and an untested feature-branch target.

Evidence for run 109: 16 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-136?run=109

Fix round 2 (human comment), session 822c6140-c4ad-4028-a647-a62b639d7044:
Changed: Engine only, plus tests. `resolveMergeConflicts` now records HEAD before it merges. If the transaction or `startRound` throws, it runs `git merge --abort` and `git reset --hard` to that HEAD, so a refused request leaves the worktree and branch as they were. A merge already in progress is never undone, since an earlier attempt made it. Any pending merge is now reused. When every path is resolved but not committed, it falls back to the refusal's file list and starts the fix round. New tests: both undo paths (conflicting merge and clean merge, with `startRound` forced to throw), the fully-resolved pending merge, a feature-branch target (MERGE_HEAD is the feature tip and the prompt note names the feature branch), and `maxFixRounds` 1 (the operator conflict round runs, then a blocking review still gets its automatic round).
Verified: `pnpm -r build`, `pnpm -r typecheck` and the full core test suite passed (exit 0, log saved). I did not rerun the web or daemon suites this round, because I changed only engine code and tests. Live-app checks (s117 to s128) are not done; they belong to the verify step.
Left: The live scratch-factoryd observations in the open verify statements (s117 to s128) are left for the verify step. s111 (feature-branch coverage) now has an engine test, so verify can close it.
Evidence: round-2/build-typecheck-core-tests.log: pnpm -r build, pnpm -r typecheck and core tests, exit 0
Verdicts:
- s108: addressed, Fresh merges are undone (merge --abort, then reset --hard to the recorded HEAD) when the transaction or startRound throws. Two tests cover the conflicting and clean paths.
- s109: addressed, New engine test with maxFixRounds 1: the operator conflict round runs, then a blocking review still starts its automatic review round (round events: conflict, then review).
- s110: addressed, Any MERGE_HEAD is now reused. With no unmerged paths it falls back to the refusal's file list and starts the fix round. A test covers it.

Review of run 109 by opus: nothing blocks merging
The round-1 problems are fixed. Fresh merges are undone when the round cannot start, any pending merge is reused, and new tests cover the maxFixRounds limit and the feature-branch target. The web, CLI and route code looks right and has tests. Only minor items remain: the undo uses `git reset --hard`, which can throw away uncommitted edits made by hand in the run worktree, and verify spent more than the $2 allowance.

Evidence for run 109: 16 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-136?run=109
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
created: 2026-12-21T08:27:39Z

---

Scope confirmed by the user: keep the HTTP API and CLI criteria. A merge refused for a conflict should start this round only when the operator asks; no automatic round for now. Build the operator-started fix round path so TASK-86 (send back a blocked run with a comment) can reuse it.

---

author: factory
created: 2026-12-21T19:12:12Z

---

executor: factory
run: 109
plan: waiting for approval

---

author: factory
created: 2026-12-21T19:16:17Z

---

executor: factory
run: 109
plan: sent back by web; revising to version 2
comment: add the button to the board card also

---

author: factory
created: 2026-12-21T19:17:21Z

---

executor: factory
run: 109
plan: waiting for approval

---

author: factory
created: 2026-12-22T01:17:46Z

---

executor: factory
run: 109
plan: approved by web

---

author: factory
created: 2026-12-22T01:17:49Z

---

executor: factory 810c667-dirty
run: 109
starting: implement

---

author: factory
created: 2026-12-22T03:39:30Z

---

executor: factory
run: 109
blocked: verify
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-22T05:53:06Z

---

executor: factory
run: 109
resumed by: web
from step: verify
limits: 30 minutes

---

author: factory
created: 2026-12-22T06:04:12Z

---

executor: factory
run: 109
sent back by: web
fix round: 2
comment: 🟡 resolveMergeConflicts merges into the run worktree before its final check, so a refusal at that check leaves a merge in progress or a new merge commit behind s108 s122 · AC3 merge into the worktree with markers left, AC10 no round on its own

Expected: The docstring says the method 'Throws ResolveConflictsError and changes nothing then'. A refused request should leave the worktree and branch as they were.
Actual: startConflictResolution runs mergeBaseIntoBranch (or reuses a pending merge) outside the store transaction. Inside the transaction it checks requireConflictRefusal again, compares the round, and calls startRound, which can throw RoundError busy or stopping. If either of those throws, the run is back in awaiting-human with MERGE_HEAD and conflict markers in its worktree, or after a clean merge with an extra merge commit on the run branch. A later Send back would then start a human fix round inside a half-finished merge. A concurrent Approve between the first check and the transaction is enough to trigger this. Passed, limited: Absence of MERGE_HEAD after refusal asserted by the engine test, not checked live.
Comments: No test covers the throw paths inside the transaction. The only merge-failed test fails before the merge starts. Verify reported pass for AC 3, AC 10; review found a problem here.
Proposed fix: Record HEAD before the merge. When the transaction throws, run git merge --abort (or git reset --merge back to the recorded HEAD) for a fresh merge. Alternatively, start the round with an intent row first and do the merge afterwards. Add a test that makes the run change state between the merge and the transaction and checks that MERGE_HEAD is gone.

🟢 A merge in progress with every path resolved but not committed makes resolveMergeConflicts fail with merge-failed on every attempt s110 · AC3 merge into the worktree with markers left

Expected: The design says factory reuses a merge an earlier attempt left in progress.
Actual: The reuse branch only applies when the merge is in progress and unmergedPaths is non-empty. With MERGE_HEAD set and no unmerged paths, the code calls mergeBaseIntoBranch, and git refuses with 'You have not concluded your merge'. The run stays stuck with merge-failed until someone fixes it by hand.
Comments: Rare: it needs someone to stage files in the worktree by hand. Verify reported pass for AC 3; review found a problem here.
Proposed fix: Whenever MERGE_HEAD is set, reuse the pending merge. Start the fix round with the refusal's file list, or start a verify round once the merge is committed.
Unobserved or weakly checked
🟡 The test for 'does not use up an automatic fix round' cannot fail and does not test a run at its limit s109 s121 · AC5 not counted against review.maxFixRounds, AC8 test coverage

Expected: The verification plan says it asserts the automatic count is unchanged and also covers a run with maxFixRounds at its limit, so that a later review-blocked round is still allowed.
Actual: merge.test.ts sets maxFixRounds 0, which resolveMergeConflicts never reads. It then asserts that no round event has source review or verify. Nothing in that test could create one, so it would pass even if conflict rounds were counted. No test sets maxFixRounds to 1, runs a conflict round, and then checks that a blocking review still starts its one automatic round. Passed, limited: No test with maxFixRounds at its limit (only 0).
Comments: Verify noticed the gap and still gave criterion 8 a qualified pass. I would mark this part of criterion 8 as not shown.
Proposed fix: Add an engine test: maxFixRounds 1, run the operator conflict round, make the review block, and assert that an automatic review fix round still starts. Or assert the run summary's review.fixRounds stays at 0 after the conflict round.
🟡 No test or live check covers the feature-branch target s111 s119 · AC3 merge into the worktree with markers left, AC4 prompt lists files

Expected: Runs whose target is a feature branch should merge that branch's tip and get the feature-branch wording in the prompt.
Actual: refusedMergeFixText has an isFeatureBranch path, and targetOf picks the feature branch, but no test exercises either one. Passed, limited: Final prompt text not read live; relies on fix.test.ts and engine.test.ts.
Proposed fix: Add one engine test with a run whose target is a feature branch, refused for a conflict, then resolved.

---

author: factory
created: 2026-12-22T06:42:43Z

---

executor: factory
run: 109
blocked: verify
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-22T08:56:31Z

---

executor: factory
run: 109
resumed by: web
from step: verify
limits: 30 minutes

---

author: factory
created: 2026-12-22T09:03:47Z

---

executor: factory
run: 109
merged: 3604cbe35a2f336c8932f5b40b2cab3e670409f3
branch: main
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 109 (branch factory/TASK-136-r1) into main as commit 3604cbe35a2f336c8932f5b40b2cab3e670409f3.

Round 1:
Changed: Core: new RunEngine.resolveMergeConflicts and ResolveConflictsError. It merges the target tip into the run worktree, leaves the markers, moves base_sha, appends run.conflictResolveRequested and starts a conflict fix round. The round isn't counted against maxFixRounds. A non-blank comment becomes an operator note and shows in the fix prompt under "Operator's guidance on combining the two sides:". A clean merge starts a verify round, and an in-progress merge is reused. checkConflictResolved reads the files from the new event when the previous sync output lists none. Daemon: POST /api/runs/:id/resolve-conflicts, wired through server.ts and factoryd.ts, and a new `factory resolve-conflicts <run-id> [comment...]` command. Web: ResolveConflictsAction on the task page and on the board card, driven by canResolveConflicts and canResolveConflictsFromStatus. Docs: design doc (merge, web app and sync sections, including the rejected alternative and the no-decision-row choice), systemArchitecture.md and repoStructure.md. Everything is committed on the branch.
Verified: Build and typecheck passed (exit 0). Core tests passed (1426 passed, 4 skipped), including 10 new real-git cases in merge.test.ts, 2 new conflict-flow tests in engine.test.ts and a prompt test in fix.test.ts. Web tests passed (438 passed). Daemon tests passed 319 of 320 on the combined run. The one failure was `projects-sync > re-syncs when config.yml changes`, a timing test unrelated to this change. It passed when rerun alone, but I did not check it on the base commit. I never got one `pnpm -r test` run to finish (it was interrupted twice), so the package runs above stand in for it. I did not run the live scratch-factoryd check, as the instructions leave that to the verify step. The `factory help` listing was seen in the built CLI output, not asserted in a test.
Left: The live check in a scratch factoryd (task page and board card buttons, a narrow-column screenshot, the CLI run, a non-conflict refusal) has not been done and is left for the verify step. The single-command `pnpm -r test` run is still unconfirmed. Oversized request bodies get 413 from the body reader rather than the 400 the plan listed. The web app shows the "too long" message for either status.

Round 2:
Changed: Engine only, plus tests. `resolveMergeConflicts` now records HEAD before it merges. If the transaction or `startRound` throws, it runs `git merge --abort` and `git reset --hard` to that HEAD, so a refused request leaves the worktree and branch as they were. A merge already in progress is never undone, since an earlier attempt made it. Any pending merge is now reused. When every path is resolved but not committed, it falls back to the refusal's file list and starts the fix round. New tests: both undo paths (conflicting merge and clean merge, with `startRound` forced to throw), the fully-resolved pending merge, a feature-branch target (MERGE_HEAD is the feature tip and the prompt note names the feature branch), and `maxFixRounds` 1 (the operator conflict round runs, then a blocking review still gets its automatic round).
Verified: `pnpm -r build`, `pnpm -r typecheck` and the full core test suite passed (exit 0, log saved). I did not rerun the web or daemon suites this round, because I changed only engine code and tests. Live-app checks (s117 to s128) are not done; they belong to the verify step.
Left: The live scratch-factoryd observations in the open verify statements (s117 to s128) are left for the verify step. s111 (feature-branch coverage) now has an engine test, so verify can close it.

Review: nothing blocked merging. The round-1 problems are fixed. Fresh merges are undone when the round cannot start, any pending merge is reused, and new tests cover the maxFixRounds limit and the feature-branch target. The web, CLI and route code looks right and has tests. Only minor items remain: the undo uses `git reset --hard`, which can throw away uncommitted edits made by hand in the run worktree, and verify spent more than the $2 allowance.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-1-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
