---
id: TASK-122.11
title: >-
  A send-back should accept requirement changes and write them to the task, and
  be refused when the task write is held or fails
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-14T01:14:37Z'
updated_date: '2026-12-22T22:28:18Z'
labels:
  - engine
  - factory:claimed
dependencies:
  - TASK-122.7
  - TASK-122.9
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 128000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A requirement the operator states in a send-back is free text today. In run 72 round 3 the operator added one ('approving the new ACs should commit those changes to their canonical home'), and the next four rounds each listed that work as a decision the task did not ask for. Backlog stays the canonical list, so the change has to reach the task, and the user chose to refuse the send-back when that write cannot be made so the run and the task cannot disagree (2026-12-13). Factory does not read requirements out of free text. See 'Operator changes to requirements and the task file' in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The send-back API and a new `factory send-back` command accept requirement changes with the comment: add an acceptance criterion or Definition of Done item, change the text of an acceptance criterion, split one into several, withdraw one (a Definition of Done item cannot be reworded in place, so a change to one is refused with the reason, as decided in TASK-122.8)
- [ ] #2 Each change is one line of text; empty text, several lines, or text identical to an existing item is refused with the reason
- [ ] #3 Factory writes the changes to the task and records them as the operator's shoulds: a change or split replaces the old should, a withdrawal removes the item from the task
- [ ] #4 When the task write is held or fails, the send-back is refused with the reason, no decision or statement is recorded, no round starts, and the refused write is not queued for later
- [ ] #5 The next round's verify judges the changed list, and a new requirement has a Coverage row
- [ ] #6 Later rounds' review does not list work a new requirement asked for as not asked for
- [ ] #7 Task files are written in the project's main checkout, whatever branch the run targets
- [ ] #8 Tests cover each kind of change, each refusal, and a held and a failed write
- [ ] #9 A send-back of a run waiting for plan approval that carries requirement changes is refused with the reason and records nothing; a plan send-back without them behaves as before
- [ ] #10 A replaced or withdrawn should is left out of renumbering, the review's list of shoulds and the close-out list of items not ticked
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 119 verification plan

### Implementation plan

## Findings from the code (the plan depends on these)

- Entry points: web `SendBackBox` in `ReviewActions.tsx` and `PlanReview.tsx` post `{text}` to `POST /api/runs/:id/send-back` (`api-routes.ts`) which calls `RunEngine.sendBack(runId, comment, actor)` (`engine.ts` ~2742, wired in `factoryd.ts` and typed `SendBackFn`). There is no `factory send-back` command (only reply, approve, resume, open, ...), so AC1's CLI half is a new command. The same handler serves a run in `awaiting-plan` (plan revision, no round, no statements) and `awaiting-human` (fix round plus an operator note). Manual moves and the watcher do not call it.
- Writes: `BacklogAdapter.write` enqueues any write when the main checkout is off its base branch (and also when older queued writes fail to flush) and returns `{status:"held"}`. The plan-approval path (`writeApprovedCriteria`) tolerates that by blocking the run and replaying on resume. A send-back cannot: a refused send-back whose write stayed queued would be applied later and the run and task would disagree. So the adapter needs a write mode that never enqueues.
- `editCriteria` and `editDefinitionOfDone` are separate ops and separate commits, so an AC-and-DoD send-back could half-apply. The Backlog CLI accepts the AC flags and `--dod/--remove-dod` in one `task edit`, so one combined op is possible.
- Statements machinery already exists (TASK-122.7): `replaces`, withdrawn verdicts, `checkStatementRows`, `checkWithdrawals`, `replacementIndex`, `shouldRefsOf` (skips replaced and withdrawn shoulds), `effectiveStatuses`. `effectiveStatuses` counts a replacement from the round after the one it was written in, and shows the new should as "not yet judged" in the round of the change. So the requirement rows must be written at the round the operator was looking at (`run.round` before `startRound`), not the new round; then the next round's verify judges the new shoulds. The operator's note stays at the new round, as today.
- Renumbering (TASK-122.9): `syncShouldNumbers` and `renumberShoulds` match every task-item should by text, replaced and withdrawn ones included. A replaced should would be listed by `unmatchedShoulds` at close-out as "not ticked", and in a change A to B then B to A the old replaced should would claim the item number first and the live one would lose its tick. `disputableShoulds` (review prompt) also lists replaced shoulds. These three must use live shoulds only.
- Verify and review re-read the task each round (`getTask`), so the changed list reaches their prompts. The review prompt already says not to report what the operator asked for as unrequested, but only for operator note text; the new items must also be named in that note.
- Task writes already go through `ctx.backlog`, which works on the project's main checkout and commits on the base branch whatever branch the run targets (AC7); it needs a test with a feature-branch run, not new code.
- Design record: `_memory/knowledgeBase/designs/run-statements.md` ("Operator changes to requirements and the task file", gap table, build order 6.5/6.6). The task's DoD item 2 names `factory-design.md`; the designs-are-the-record rule means the update goes in `run-statements.md`.

## Steps, in order

1. **Pure validation, new `packages/core/src/engine/requirement-changes.ts`** (with tests):
   - Types and zod schema `requirementChangesSchema`: array of `{action:"add", kind:"ac"|"dod", text}`, `{action:"change", kind, number, text}`, `{action:"split", kind, number, texts:[>=2]}`, `{action:"withdraw", kind, number}`.
   - `checkRequirementChanges(changes, task)` returns `{ok:true, plan}` or `{ok:false, reason}` (first reason, naming the entry). Refusals, as constants in `constants.ts`: empty or whitespace text; text with a line break; text equal (trimmed, `sameItemText`) to an existing item of the same list or to another text in the request; number not an item of the list; the same item changed, split or withdrawn twice; split with fewer than 2 parts; `change` of a DoD item (reason: Backlog cannot reword a DoD item in place, so withdraw it and add the new text, or split it); a change that leaves the text unchanged. The plan holds, per list, the removals (number and text), amendments (AC only: number, text, newText) and additions in order.
2. **Adapter, `backlog/adapter.ts` and `queue.ts`**:
   - New `WriteOp` kind `edit-requirements` (AC remove/amend/add plus DoD remove/add) and `applyWrite` branch that runs one `backlog task edit` built from `criteriaEditArgs` and `dodEditArgs` (shared head, both flag groups) under `runWithLockRetry`, then `commitTaskFile` with a new subject constant. Empty result means no command and no commit (idempotent replay).
   - `editRequirements(taskId, changes)` returns `{status:"applied"} | {status:"refused", reason:"off-base", branch} | {status:"refused", reason:"queue"}`. Under `withCheckout` it never calls `queue.enqueue`: off base returns refused; a non-empty queue is flushed first and a flush error returns refused. A failing command or commit throws (`BacklogCommandError`, `BacklogCheckoutError`, lock error).
   - Add `editRequirements` to the `Pick` of adapter methods in `engine.ts` (line ~283) and to the fake backlog in `engine.test.ts` (with `holdEditRequirements` and `failEditRequirements` switches, applying the op through the real arg builders like the existing fake `editCriteria`).
3. **Live-should helper, `engine/replacements.ts`**: `liveShoulds(statements)` returns task-item shoulds not replaced or withdrawn. Use it in `syncShouldNumbers` (`engine.ts`), in `unmatchedShoulds` (`merge.ts`, skip shoulds whose effective status is replaced or withdrawn), and in `disputableShoulds` (`engine.ts`). Update the gap-table text in the design.
4. **Engine, `RunEngine.sendBack(runId, comment, actor, requirementChanges?)`** and new `SEND_BACK_ERROR_CODE` values `invalidRequirement`, `taskWriteHeld`, `taskWriteFailed` (and constants for their messages):
   - No changes given: behavior exactly as today, including the empty-comment refusal. Changes given: the comment may be empty.
   - Changes given and the run is not in `awaiting-human` with no open question: refuse with `notSendable` and a reason that a plan send-back takes no requirement changes (before any write).
   - Otherwise, before the transaction: `syncShouldNumbers` (task read, numbers current), read the task, `checkRequirementChanges` (refuse as `invalidRequirement`), find each touched item's live should ref with `shouldRefsOf(..., replacementIndex(...)).item(kind, number)` (none for a run without shoulds or an item with no should), call `editRequirements`. `refused` becomes `taskWriteHeld` with the branch and the reason to put the checkout back on base; a throw becomes `taskWriteFailed` with the error text. Then re-read the task and check that every added or new text is present and every removed text is gone; if not, refuse with `taskWriteFailed` (the task changed while writing). Then `syncShouldNumbers` again with the fresh task so surviving shoulds follow the renumbering.
   - Only after that, the existing transaction (state re-check, decision, `startRound`, note) plus: requirement rows written in the same transaction at the round before `startRound`: add gives a should (author operator, title the text, `data {source, number}` with the number taken from the post-write task by text); change and split give shoulds with `replaces:[oldRef]`; withdraw gives a `withdrawn` verdict replying to the old should (author operator). Run the rows through `checkStatementRows` and `checkWithdrawals`; an item with no live should gets a plain should (change, split) or no row (withdraw). A run without shoulds (began before the table) gets no requirement rows but the task is still written.
   - The note body and the fix comment are the comment followed by a "Requirement changes" block, one line per change in words with the item number (for example `Added AC 9: ...`, `Changed AC 2 to: ...`, `Split DoD 1 into DoD 4, DoD 5: ...`, `Withdrew AC 3`). The decision comment, the `run.sentBack` event payload (add `requirementChanges`) and the task comment use the same text.
   - Residual race: the state can change between the pre-check and the transaction (operator or watcher action in the same moment); then the transaction refuses as today, the task is already written, and the error log names the task and the changes. Document it in the design.
5. **Review and fix prompts**: in `review.ts` (`REVIEW_JOBS_INSTRUCTION` job 3 or `THREADS_REVIEW_INSTRUCTION`) add one sentence: requirement changes the operator made are listed under "What the operator said" and appear as AC/DoD items; work they ask for is asked for. Same sentence in the fix and verify thread notes if they restate the operator's text. Keep prompt tests current.
6. **API, `api-routes.ts`, `server.ts`, `factoryd.ts`**: `SendBackFn` gets a fourth argument; the route accepts optional `requirementChanges`, parses with `requirementChangesSchema` (bad shape gives 400 `bad-request` with the field path) and passes it on. `SEND_BACK_STATUS`: `invalidRequirement` 400, `taskWriteHeld` 409, `taskWriteFailed` 500 (or 503 when the error is a checkout error). The error body keeps `{code, message}` so the reason reaches the caller. `api.ts` in web gets the optional `requirementChanges` field on `SendBackBody` only as a type (no UI; that is TASK-122.12).
7. **CLI, new `packages/daemon/src/send-back.ts` and `cli.ts`**: `factory send-back <run-id> [comment...|-] [--add-ac TEXT]... [--add-dod TEXT]... [--change-ac N=TEXT]... [--split-ac N=TEXT]... [--split-dod N=TEXT]... [--withdraw-ac N]... [--withdraw-dod N]...` using `parseArgs` with `multiple: true`; split flags with the same N group into one split in flag order; text after the first `=`. Posts with `actor: CLI_ACTOR`; prints `sent back run N; fix round R starts` on success, and on a refusal exits 1 printing the daemon's reason (same pattern as `reply.ts`). Add to `USAGE` in `cli.ts`; flag names as exported constants.
8. **Tests** (see verification plan for the list), then docs:
   - `_memory/knowledgeBase/designs/run-statements.md`: mark the send-back gap and build steps 6.5 (API and CLI half) and 6.6 done, add build decisions (write mode that never queues, one combined edit, rows written at the round before the new one, live-only renumbering, DoD change refusal, plan send-back refusal, residual race), update the gap table.
   - `_memory/basicTruths/systemArchitecture.md` and `repoStructure.md`: add `engine/requirement-changes.ts`, `editRequirements`, `factory send-back` (`send-back.ts`) and the send-back description; if architecture has no send-back section, record why no further change is needed.
   - `.claude/skills/verify-factory`: add a short `features/send-back.md` (CLI and API recipe, refused cases) and link it from `features/README.md`.
9. Run the narrow tests per step, then `pnpm -r typecheck` and `pnpm -r test` once at the end; paste the summary line in the task notes.

### Verification plan

### Approach

Unit and engine tests prove each rule. One live pass in a scratch factoryd (verify-factory skill: Launch, Doctor, Drive, Cleanup; `seed-agent-task.sh plain`, `factory approve`, `factory send-back`, `drive.py api`, `drive.py snap`) proves the change through the entry points a user has. I will not run the web form for requirement changes, because the web has no control for them until TASK-122.12; I will instead check with a screenshot that the existing web send-back form still works unchanged on a text-only send-back and shows a refusal reason. Cost: the plain task reaches awaiting-human for about $0.22, the fix round with verify and review for about $0.25 more, so about $0.5 in total, inside the $2 allowance. Cleanup runs afterwards.

### Acceptance criteria (numbered as they will be after the criteria changes; 1, 4 amended, 9 and 10 new)

1. (amended) API and CLI accept the changes: engine tests send each kind (add AC, add DoD, change AC, split AC, split DoD, withdraw AC, withdraw DoD) and assert the task and rows; route tests post the JSON; CLI tests parse every flag and the stdin marker; live run drives `factory send-back 1 "..." --add-ac "..." --split-ac 1=... --split-ac 1=... --withdraw-dod 1` against the scratch run and reads the task file and `statements` table.
2. Refusals with the reason: engine and unit tests for empty text, multi-line text, text identical to an existing item (also within the request and equal to the item's own text), unknown number, same item twice, split with one part, DoD change; assert reason text, that nothing was written to the task, no decision, statement, event or round. Live: one refused CLI call (identical text) shows the reason on stderr and exit 1.
3. Task write and shoulds: engine tests read the fake task after each kind and the statements: change and split rows replace the old should (`replaces`), withdrawal writes a `withdrawn` operator verdict and the item is gone from the task, add writes a should with the right number; numbers of surviving shoulds are renumbered after a withdrawal; a run without shoulds still writes the task. Live: read `backlog/tasks/*.md` and `sqlite3 -readonly state.db "select ref,kind,title,replaces,round,author from statements"`.
4. (amended) Held or failed write refuses with the reason, nothing recorded, no round: tests with the fake's held and failing switches, a real-adapter integration test with the checkout on another branch and one with a failing `backlog` command (both leave the queue empty), and a test that a failure after the edit but before the record is reported as `taskWriteFailed`. Live: `git -C <scratch project> checkout -b other`, run `factory send-back` with a change, expect exit 1 naming the branch, then assert `decisions`, `statements`, `runs.round` and the held-write queue are unchanged; check the branch back out afterwards and send again successfully.
5. Next round judges the changed list and a new requirement has a Coverage row: engine test that runs the next round with the fake runner and asserts the verify prompt lists the new item, the new should has a verdict in round 2, and `effectiveStatuses` for round 2 gives the replaced one nothing and the new one a verdict. Live: after the fix round finishes, open the run's evidence page (`drive.py snap` on the task page, evidence panel) and check that the added AC has a Coverage row and the withdrawn item does not; keep the screenshot and the evidence markdown.
6. Review does not list work for a new requirement as not asked for: prompt test that the review prompt contains the "Requirement changes" lines under "What the operator said" and the sentence that this work was asked for; fix prompt test that it contains the same lines. The live review runs on the same prompt; I will report what it said about the added item, but a Haiku reviewer's wording is not asserted.
7. Task files written in the main checkout whatever the run targets: engine test with a run whose target branch is a feature branch (assert the backlog write goes through `ctx.backlog` and the commit is on the base branch of the main checkout); adapter integration test that the commit lands on the base branch while a run worktree exists.
8. Tests cover each kind, each refusal, a held and a failed write: read the test names in the diff against the list in 1-4.
9. (new) A send-back of a run waiting for plan approval that carries requirement changes is refused with the reason and nothing is recorded; a plan send-back without them is unchanged: engine test for both, plus live `factory send-back` on a second task parked at `awaiting-plan` with `--add-ac`, and without flags (existing behavior).
10. (new) A refused write is not replayed later: adapter test that `editRequirements` while off base leaves `queue.list()` empty, and that after returning the checkout to base `flushHeld` writes nothing; live check that the task file is unchanged after the checkout returns to base.

### Definition of done

1. Read systemArchitecture.md and repoStructure.md against the diff; confirm the new module, adapter method, CLI command and send-back description are in them, or the note saying why not.
2. Read the diff of `run-statements.md` (the design record; `factory-design.md` is only touched if it describes send-back) for the build decisions, the closed gap rows and the rejected alternatives (no-hold mode versus replaying held writes; two edits versus one; writing rows at the new round; remove plus re-add for DoD change).
3. Run the narrow tests per file (requirement-changes, adapter, engine sendBack block, send-back routes, send-back CLI, review and fix prompt tests, merge and threads tests for the live-should filter), then `pnpm -r typecheck` and `pnpm -r test` once at the end; paste the summary line.

### Edge cases and nearby features to re-check

- Existing text-only send-back (review and plan) behaves as before: existing sendBack tests, `send-back-routes.test.ts`, `ReviewActions.test.tsx`, `PlanReview.test.tsx` all pass unchanged; live web send-back of text only on a second round.
- Change A to B then B to A over two send-backs: the live should is ticked at Approve (renumber test), and close-out lists no "not ticked" problem for replaced shoulds.
- Withdrawing an item renumbers later ones; a later verify verdict lands on the right should.
- Approve after a send-back with a split: only live passes are ticked.
- `disputableShoulds` no longer lists replaced or withdrawn shoulds in the review prompt.
- Plan-approval criteria write (`writeApprovedCriteria`) still blocks on a held write and still replays on resume (its tests are unchanged).
- Empty AC list after withdrawing the last AC uses `--clear-ac`; covered by an adapter test against the real `backlog` CLI.

### Scenarios

1. Send back with requirement changes, CLI
   - One-line spec: An operator sends a run waiting for review back with a comment and requirement changes; the task and run both reflect them.
   - Steps:
     1. Launch a scratch factoryd, seed the plain agent task, approve its plan and wait for the run to reach awaiting-human.
     2. Run `factory send-back <run> "Do the new item too" --add-ac "hello.txt ends with a newline" --split-ac 1="part one" --split-ac 1="part two" --withdraw-dod 1` with the scratch FACTORY_HOME; expect exit 0 and a line naming the new fix round.
     3. Read the task file in the scratch project: the new AC is present, AC 1 is replaced by its two parts, the DoD item is gone, and the change is one commit on main that touches only the task file.
     4. Query the statements table: the replacing shoulds name the old should in `replaces`, the withdrawal is a withdrawn verdict by the operator, the note body lists the changes, and the run is in round 2.
     5. Wait for the fix round to finish and open the task page evidence: the added AC and the two parts have Coverage rows with a verify verdict, the replaced AC and withdrawn DoD item are not judged.
2. Send back with requirement changes, API
   - One-line spec: The same request over the HTTP API returns the run detail, and a malformed list is refused with a 400.
   - Steps:
     1. POST /api/runs/<id>/send-back with {text, requirementChanges:[{action:"add",kind:"dod",text:"..."}]} through `drive.py api --method POST --json`; expect 200 and the run in the fix state.
     2. POST a body whose requirementChanges has an unknown action; expect 400 with the field path in the message and no new decision row.
     3. POST a body with only {text}; expect the old behavior.
3. Invalid requirement refused with the reason
   - One-line spec: Each invalid change is refused with a one-line reason and nothing is recorded.
   - Steps:
     1. Send an add with empty text; expect refusal naming the empty text.
     2. Send an add whose text contains a line break; expect refusal naming several lines.
     3. Send an add whose text equals an existing AC; expect refusal saying it is identical to AC N.
     4. Send a change of an unknown item number; expect refusal naming the number.
     5. Send a DoD change; expect refusal saying a DoD item cannot be reworded in place and suggesting withdraw and add.
     6. After every refusal, check the decisions, statements and rounds counts and the task file are unchanged.
4. Task write held because the main checkout is off base
   - One-line spec: The send-back is refused and the write is not replayed later.
   - Steps:
     1. In the scratch project run `git checkout -b other` so the main checkout is off main.
     2. Run `factory send-back` with an added AC; expect exit 1 and a message naming the branch `other` and what to do.
     3. Check the run is still awaiting-human in round 1 with no new decision or statement rows, and the task file has no new AC.
     4. Check the main checkout back out to main and confirm the task file still has no new AC (nothing was queued).
     5. Repeat the send-back; expect it to succeed.
5. Task write fails
   - One-line spec: A failing backlog write refuses the send-back with the error and leaves the run alone.
   - Steps:
     1. In the engine and adapter tests, make the backlog edit command fail (non-zero exit) during a send-back with changes.
     2. Expect `task-write-failed` with the command's error text, no decision, statements, event or round.
     3. Make the post-write read show the expected text missing; expect the same refusal.
6. Plan send-back with requirement changes
   - One-line spec: A run waiting for plan approval takes no requirement changes, and its plain send-back still works.
   - Steps:
     1. Seed a second plain task and wait for awaiting-plan.
     2. Run `factory send-back` with a comment and `--add-ac`; expect exit 1 and the reason that a plan send-back takes no requirement changes; the task file and decisions are unchanged.
     3. Run `factory send-back <run> "revise"` with no flags; expect the plan revision as before.
7. Later rounds and Approve
   - One-line spec: The changed list carries through review, verify and Approve ticks.
   - Steps:
     1. Check the round 2 review prompt (test) contains the Requirement changes lines and the sentence that the work was asked for.
     2. Withdraw an item and approve in a later round (test): close-out lists no not-ticked problem for replaced or withdrawn shoulds and ticks the live ones.
     3. Change an AC from A to B and back to A over two send-backs (test): the live should is ticked.
8. Existing web send-back form
   - One-line spec: The text-only send-back from the task page still works and shows a refusal reason.
   - Steps:
     1. With a run at awaiting-human, open the task page with Playwright, type a comment in the Send back box and send; expect the confirmation and a new round.
     2. Send an empty comment; expect the existing empty-comment message.

### Expected methods

- AC 1: observed
- AC 2: test
- AC 3: observed
- AC 4: observed
- AC 5: observed
- AC 6: test
- AC 7: test
- AC 8: read
- AC 9: test
- AC 10: test
- DoD 1: read
- DoD 2: read
- DoD 3: test

<!-- factory:end run 119 plan -->
<!-- SECTION:PLAN:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-22T22:10:04Z

---

executor: factory
run: 119
plan: waiting for approval

---

author: factory
created: 2026-12-22T22:14:11Z

---

executor: factory
run: 119
plan: approved by web
acceptance criteria proposed to add:
- A send-back of a run waiting for plan approval that carries requirement changes is refused with the reason and records nothing; a plan send-back without them behaves as before
- A replaced or withdrawn should is left out of renumbering, the review's list of shoulds and the close-out list of items not ticked
acceptance criteria proposed to amend:
- 1. The send-back API and `factory` CLI accept requirement changes with the comment: add an acceptance criterion or Definition of Done item, change the text of one, split one into several, withdraw one -> The send-back API and a new `factory send-back` command accept requirement changes with the comment: add an acceptance criterion or Definition of Done item, change the text of an acceptance criterion, split one into several, withdraw one (a Definition of Done item cannot be reworded in place, so a change to one is refused with the reason, as decided in TASK-122.8)
- 4. When the task write is held or fails, the send-back is refused with the reason, no statement is recorded and no round starts -> When the task write is held or fails, the send-back is refused with the reason, no decision or statement is recorded, no round starts, and the refused write is not queued for later

---
<!-- COMMENTS:END -->
