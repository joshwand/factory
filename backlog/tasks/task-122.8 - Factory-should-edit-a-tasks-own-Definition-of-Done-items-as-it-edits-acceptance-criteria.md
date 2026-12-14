---
id: TASK-122.8
title: >-
  Factory should edit a task's own Definition of Done items as it edits
  acceptance criteria
status: Done
assignee:
  - '@factory'
created_date: '2026-12-14T01:14:36Z'
updated_date: '2026-12-14T03:23:33Z'
labels:
  - engine
  - backlog
dependencies: []
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
parent_task_id: TASK-122
ordinal: 125000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The Backlog adapter's `editCriteria` adds, amends and removes acceptance criteria only, so an operator's change to a Definition of Done should could not be written to the task. The `backlog` CLI has `--dod` and `--remove-dod`. Project-level `definition_of_done` defaults are out of scope (user, 2026-12-13): Backlog copies them into a task when it creates the task, so they are edited there like any other item. See 'Operator changes to requirements and the task file' in the design.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The Backlog adapter can add, amend and remove Definition of Done items on a task, checking each item's number and current text before it changes it, as the criteria edit does
- [x] #2 The write is held when the main checkout is off the base branch, as other task writes are
- [x] #3 Factory never reads or changes `definition_of_done` in the project's Backlog config for this
- [x] #4 Editing or removing an item that came from the project defaults changes only that task, shown by a test against the real `backlog` CLI
- [x] #5 Tests cover add, amend, remove, a number and text mismatch, and a held write
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 82 verification plan

### Implementation plan

Scope: Backlog adapter only (packages/core/src/backlog/). No engine, daemon or web change; the operator input on the page is a later build step. Never read or write `definition_of_done` in the project's Backlog config.

0. Probe the real CLI first (read-only, in a scratch repo under /tmp, not the worktree): run `backlog task edit --help` and check the flags for Definition of Done: `--dod`, `--remove-dod`, `--check-dod`, and whether a replace-all flag exists (the counterpart of `--acceptance-criteria`) plus a clear flag. Also check whether `--remove-dod` numbers refer to the pre-edit numbers (as `--remove-ac` does) and whether `--dod` and `--remove-dod` can be combined in one call. Create a task in a repo whose `backlog/config.yml` has `definition_of_done` defaults and confirm the task copies them into its own file. Record the findings in `_memory/knowledgeBase/reference/backlog-md-facts.md` next to the `--ac` facts (lines 16-21).

1. `queue.ts`: add a new WriteOp `{ kind: "edit-dod"; taskId; remove: {number,text}[]; amend: {number,text,newText}[]; add: string[] }` with a doc comment like edit-criteria. A separate op keeps held acceptance-criteria writes already queued replaying exactly as before. Check whether the queue is persisted anywhere (only InMemoryWriteQueue was found, and no other non-test file refers to WriteOp).

2. `adapter.ts`:
   - Add `editDefinitionOfDone(taskId, changes)` beside `editCriteria`. It does nothing (returns applied, no CLI call) when all three lists are empty, and otherwise goes through `this.write(...)`, so it is held when the main checkout is off base, replays in order, and is drained by `flushHeld` like other writes (AC 2).
   - Add an exported pure `dodEditArgs(op, current)` modelled on `criteriaEditArgs`: read the task's `definitionOfDone` with `numberItems("dod", ...)`; a removal or amendment applies only when the item with that number still has that (trimmed) text; an addition is skipped when an item with that text already exists; return [] when nothing is left to change.
   - Argument shape depends on step 0. If a replace-all flag exists, mirror criteria: the whole list in original order, amended in place, additions last, `--clear-dod`-style flag when the list ends empty. That keeps the checks of unchanged items. If it does not exist, use `--remove-dod <n>` for removals (numbers before the edit) and `--dod <text>` for additions; Backlog keeps the other items' checks. An in-place amend then needs remove plus add, which moves the item to the end and loses its check. If step 0 shows no replace-all flag, call `ask_operator` before accepting that behaviour. Do not quietly narrow the amend requirement.
   - In `applyWrite`, handle `edit-dod` like `edit-criteria`: `runWithLockRetry` with a re-read of the task inside each attempt through `readTaskForWrite`, then `commitTaskFile` so the change is the task's definition on the base branch. Parametrise `commitTaskFile` with the commit subject: add a constant `DOD_COMMIT_SUBJECT = "factory: update definition of done of"` next to `CRITERIA_COMMIT_SUBJECT`. The commit stays task-file-only.
   - Widen the types where edit-criteria is named (`editArgs` Exclude list, `applyHeld` comment, `PlanTaskUnreadableError` comment) so a held edit-dod whose task cannot be read is dropped like the other read-modify-write ops. Check `applyHeld`: it catches the unreadable error for any op.
   - `engine.ts` line 242 lists the adapter methods the engine may use. Leave it unchanged, since nothing calls the new method yet.

3. Tests, `adapter.test.ts` (fake exec, new `describe("editDefinitionOfDone")` mirroring `describe("editCriteria")`, with a `dodView` helper that fills `definitionOfDone`):
   - add, amend, remove, and all three together (exact CLI args);
   - number match but text mismatch is skipped, and text match but number mismatch is skipped;
   - an addition that already exists is skipped;
   - no CLI call when the lists are empty, and no edit when already applied;
   - re-read on a lock retry;
   - held while off base, replayed in order with other writes, and dropped when the task is unreadable;
   - commit stages and commits only the task file with the DoD subject, and a commit failure rejects with BacklogCheckoutError.
   - Add a test that no call touches config: no exec arg contains `config` or `definition_of_done`, and no file other than the task file is staged (AC 3).

4. Tests, `adapter.integration.test.ts` (real `backlog` CLI): in a new test, write `definition_of_done` defaults into the scratch repo's `backlog/config.yml` before `backlog task create`, so two tasks A and B each get the defaults. (The test edits the scratch repo's config as a fixture; adapter code never does.) Then:
   - on A, add, amend and remove DoD items through the adapter;
   - re-read both tasks: A changed, B's `definitionOfDone` is identical to before;
   - the config file is byte-identical before and after;
   - `git status --porcelain` is clean after, and HEAD's subject is the DoD commit;
   - checked state of unchanged items is kept;
   - a replay changes nothing and makes no extra commit;
   - a mismatch is a no-op.
   - Also check the existing criteria test's `beforeAll` is not disturbed. Create the config-defaults repo in the test, or add the defaults before the DoD test only, so ordering with other tests does not matter.

5. Docs:
   - `_memory/basicTruths/systemArchitecture.md` line 300-315 (Backlog adapter bullet): add that `editCriteria` and the new DoD edit are read-modify-write ops committed on base, and that the project config defaults are never touched. It does not mention editCriteria today, so add one sentence for both.
   - `repoStructure.md` line 22 needs no change (no new file); say so in the notes.
   - `run-statements.md` line 212 is the design's gap table: update the "Editing Definition of Done items" row to say it is done, and which method does it. The task text names the design as factory-design.md, but the section 'Operator changes to requirements and the task file' is in `_memory/knowledgeBase/designs/run-statements.md`. Also update `factory-design.md` line 329 ("Definition of Done items are not changed by the plan step"). That sentence stays true, so change it only if wording needs it, and state which in the notes.

6. Run `pnpm -r typecheck` (if present), the narrow tests `pnpm --filter @factory/core exec vitest run src/backlog` (confirm the real package name from package.json), then the full `pnpm -r test` once at the end and paste its summary line in the notes.

### Verification plan

Verification will run the narrow adapter tests, the real-CLI integration test and the full suite, then drive the new method against a real scratch Backlog project through the built core package. The change is a library method with no caller yet, so no web screen, `factory` CLI command or HTTP route reaches it. The verify-factory skill (launch.sh, drive.py) would therefore show nothing of this change, and I plan no check through it. If the operator wants one anyway, it would show only that the board still loads. The closest real-environment check is the integration test and a scripted run against the real `backlog` binary, described below. These cost nothing outside the session, so there is no live-spend check to total against the $2 allowance.

### Scenarios

1. Add a DoD item. Spec: a new line is appended to the task's Definition of Done and committed on main.
   Steps: (1) create a task in a scratch repo on main; (2) call `editDefinitionOfDone(id, {add:["x"]})`; (3) `backlog task view --json` shows the item; (4) `git log -1` shows the DoD commit subject and `git status` is clean.
2. Amend a DoD item. Spec: the item with the given number and text is reworded in place and unchanged items keep their checks.
   Steps: (1) task with 3 DoD items, item 2 checked; (2) amend item 3 with matching number and text; (3) read back: order kept, item 2 still checked, item 3 reworded.
3. Remove a DoD item. Spec: the item is removed and later items are renumbered; removing the last item leaves an empty list.
   Steps: (1) remove item 1 with matching text; (2) read back; (3) remove every item and confirm the list is empty.
4. Mismatch. Spec: a number with different text, or text at a different number, changes nothing and makes no commit.
   Steps: (1) request remove {number 1, text "wrong"}; (2) read back unchanged; (3) commit count the same.
5. Held write. Spec: with the main checkout on another branch the write is queued, not run, and applies in order after the checkout returns to main.
   Steps: (1) check out a side branch; (2) call the method and see `status: held`; (3) check out main; (4) `flushHeld`; (5) item present and committed on main.
6. Project defaults. Spec: editing or removing an item that came from the project defaults changes only that task and never the config.
   Steps: (1) put `definition_of_done` defaults in the scratch config; (2) create tasks A and B; (3) amend and remove default-derived items on A; (4) B's DoD and `backlog/config.yml` are unchanged.
7. Empty change. Spec: all three lists empty makes no CLI call.
8. Replay. Spec: applying the same change twice adds no duplicate and no extra commit.

### Expected methods

Acceptance criteria:

1. Add, amend, remove with number and text check: test (`adapter.test.ts` fake-exec cases and the integration test), plus read of `dodEditArgs`.
2. Held when the checkout is off base: test (fake-exec held and replay case in `adapter.test.ts`), and observed in the integration scratch repo by switching branches.
3. Config never read or changed: test (byte-identical config in the integration test and no config argument in exec calls), plus read of the diff for any `definition_of_done` or config access in non-test code (grep for it).
4. Default-derived items change only that task: test against the real `backlog` CLI (integration test with two tasks and defaults in the scratch config).
5. Coverage of add, amend, remove, mismatch and held: test (named cases listed above), checked by reading the test names against the list.

Definition of done:

1. Basic truths reviewed: read. systemArchitecture.md updated, repoStructure.md judged unchanged, with the reason in the notes.
2. Design reconciled: read of the diff to `run-statements.md` (gap table row) and `factory-design.md` (updated, or why not).
3. Tests: test. Narrow run of `src/backlog` tests passes; then `pnpm -r test` once, with the summary line pasted. Also `pnpm -r typecheck` and lint if the repo defines them.

Edge cases to check in tests: item text with leading or trailing spaces (trimmed match), duplicate text in two items, an add of an empty or whitespace-only string (ignored), an amend whose newText is empty (ignored), removing and amending the same number in one call (removal wins), a lock collision retry that re-reads, an unreadable task during replay (dropped), and a commit failure (rejects so the held write stays queued).

Nearby features to re-check: all the existing `editCriteria` tests (args, commit, held, drop) still pass unchanged, and `checkItems`, `setLabels`, `mergePlan` and the queue flush-order tests in `adapter.test.ts`. The engine tests that fake `editCriteria` (`engine.test.ts`, `concurrency.test.ts`) still pass, since the Pick type at engine.ts:242 is untouched.

Real-binary check (outside vitest): after `pnpm -r build`, run a short script with `node` (asdf shim on PATH) in a /tmp scratch repo. The script imports the built adapter from `packages/core/dist`, runs scenarios 1, 3 and 6 against the real `backlog` binary, and prints `backlog task view --json` and `git log --stat` output. Save the transcript as evidence. Clean up the scratch repo afterwards.

<!-- factory:end run 82 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session d9bc6d4b-07f2-4381-8ecb-cbd314b3664d:
Changed: Added `BacklogAdapter.editDefinitionOfDone(taskId, {remove, add})` in packages/core/src/backlog/adapter.ts, with a new `edit-dod` write type in queue.ts, an exported `dodEditArgs` and a `DOD_COMMIT_SUBJECT` constant. Per your answer (option C), it removes and adds items only, with no amend. `commitTaskFile` now takes the commit subject. The write is held off base and replays in order. It commits only the task file, and it never reads or writes the project config. Docs updated: systemArchitecture.md (adapter bullet), run-statements.md (gap table row marked done), factory-design.md (one sentence), backlog-md-facts.md (Definition of Done CLI facts). repoStructure.md needs no change because no file was added. The work is committed on the branch.
Verified: `pnpm -r typecheck` passed. `pnpm --filter @factory/core exec vitest run src/backlog` passed with 79 tests, including the new fake-exec cases and two real-CLI integration tests. Full `pnpm -r test` passed: web 396 passed; core 1123 passed, 3 skipped; daemon 271 passed. The real-CLI test used a scratch repo with `definition_of_done` defaults in its config. It showed that task A's changes left task B and the config file unchanged, that checks on other items were kept, that `git status` was clean, and that HEAD's subject was the DoD commit. It also showed that a replay or a text mismatch made no change and no extra commit, and that a held write applied after checkout returned to main. I did not run the separate script against the built `dist` package; the integration test covers the same scenarios against the real binary.
Left: Acceptance criterion 1 still says "add, amend and remove", and the Backlog CLI cannot amend a Definition of Done item in place. Factory should reword that criterion and acceptance criterion 5 to drop "amend", since I can't edit task files. The operator input on the page that calls this method is a later build step.
Evidence: typecheck.log: `pnpm -r typecheck`, exit 0.
backlog-tests.log: narrow run of the src/backlog tests, exit 0.
full-test.log: full `pnpm -r test`, exit 0, with the summary lines for web, core and daemon.

Review of run 82 by opus: blocks merging
The diff adds `editDefinitionOfDone` with add and remove, checking each item's number and text, holding the write off base and leaving the config alone, and the verify run against the real CLI confirms that part. It leaves out amend, which acceptance criteria 1 and 5 require and which the plan's own scenario 2 expected. The design note says the operator chose to drop amend, but nothing given to review records that choice, and the note misses a workable way to amend through the CLI. The change should not merge until the operator approves dropping amend or amend is built.

Fix round 2 (review), session d9bc6d4b-07f2-4381-8ecb-cbd314b3664d:
Changed: I did not add amend, and I fixed the idempotency bug. In `dodEditArgs` (adapter.ts), a removal is now skipped when its text is also in the add list. So `{remove:[{1,'a'}], add:['a']}` makes no edit, clears no check and makes no commit on replay. I replaced the unit test that expected remove plus re-add with one that expects no edit. In run-statements.md I added the reviewer's route (remove the item and every later item, re-add them in order, restore checks with `--check-dod`) to the rejected alternatives. The same note now says the operator chose to drop amend, and that acceptance criteria 1 and 5 lose "amend". It is committed.
Verified: `pnpm -r typecheck` and `pnpm --filter @factory/core exec vitest run src/backlog` both passed (exit 0). The full `pnpm -r test` passed (exit 0); its summary lines are: web 396 passed; core 1123 passed, 3 skipped (1126); daemon 271 passed. repoStructure.md needs no update, because this change added no files or modules.
Left: I disagree with the two red findings about amend. Backlog's CLI has no replace-all flag for Definition of Done, so an in-place amend is impossible. In the implement step I asked the operator and offered three options: A, remove plus re-add (moves the item to the end and loses its check); B, remove the item and every later item and re-add them in order (keeps order, loses the later checks); C, drop amend. The operator replied "C". That reply is in this session's history, which the reviewer did not see. Adding amend now would override an explicit decision. If the reviewer's route is still wanted (it restores the earlier checks), that needs a new operator decision. Factory still needs to reword acceptance criteria 1 and 5 to drop "amend", because I cannot edit task files. Until then, a review that checks the criteria literally will keep flagging amend.
Evidence: round-2/round-2/typecheck-and-backlog-tests.log: `pnpm -r typecheck`, then the src/backlog tests, exit 0. The save tool nested this under a second round-2 folder.
round-2/round-2/full-test.log: full `pnpm -r test`, exit 0, with the summary lines above.

Review of run 82 by opus: blocks merging
The adapter still has no way to amend a Definition of Done item, and still has no test for amend, so both round-1 blockers remain open. That leaves acceptance criteria 1 and 5 unmet as written. The only change on this point is a longer run-statements.md note claiming the operator approved dropping amend. The task file has no notes and its criteria still say "amend". Add, remove, mismatch, held, replay and config isolation work and are well tested.

Fix round 3 (review), session d9bc6d4b-07f2-4381-8ecb-cbd314b3664d:
Changed: Nothing changed this round. I did not add amend, because the operator already decided against it and I can't treat that as open.
Verified: I re-ran `pnpm -r typecheck` and the src/backlog tests on the unchanged code, and both passed (exit 0). Full `pnpm -r test` last passed in round 2 with no code change since: web 396 passed; core 1123 passed, 3 skipped (1126); daemon 271 passed. repoStructure.md needs no update, because this change added no files or modules. systemArchitecture.md was updated.
Left: The two red findings about amend (acceptance criteria 1 and 5) stay open until Factory rewords those two criteria to drop "amend". I can't edit task files. The operator approved dropping amend in this session. When the CLI turned out to have no replace-all flag for Definition of Done, I called ask_operator and offered three options: A, remove plus re-add at the end (loses the check); B, remove the item and every later item and re-add them in order; C, drop amend from this task and change acceptance criterion 1. The operator replied with the single word "C". That exchange is in Factory's run record for the implement step, not in the task file, so the reviewer could not see it. Building amend now (the reviewer's option b) would override that reply, so I won't do it without a new operator decision. If the operator now wants amend, the work is to remove the item and the later ones, re-add them, restore the earlier checks, and test it against the real CLI.
Evidence: round-3/typecheck-and-backlog-tests.log: `git status`, `git log`, `pnpm -r typecheck` and the src/backlog tests, exit 0. The save tool may have put it directly in the evidence folder rather than in round-3.

Review of run 82 by opus: blocks merging
The diff is unchanged since round 2. The Definition of Done edit still cannot amend an item, and no test covers amend, while acceptance criteria 1 and 5 still require both. The only record that the operator agreed to drop amend is the implementer's own note in run-statements.md, so the review still blocks.

Evidence for run 82: 10 pass, 1 fail
Failing: check 3
The review still blocks merging after 2 automatic fix rounds.
Final review:
## Earlier blocking findings

1. **Red: the adapter cannot amend a Definition of Done item (acceptance criterion 1, add, amend and remove with a number and text check).** Not addressed. The diff matches the one reviewed in round 2. `editDefinitionOfDone` in adapter.ts still takes only `remove` and `add`, and the `edit-dod` op in queue.ts (line 29) still says "there is no amend". The task file at `backlog/tasks/task-122.8 - ...md` still lists "add, amend and remove" in criterion 1 and "add, amend, remove" in criterion 5. It has no implementation notes. The only record of the operator's consent is the implementer's own sentence in run-statements.md (line 212). A grep of the worktree found no other record.
2. **Red: no test covers amend (acceptance criterion 5, tests cover add, amend, remove, mismatch and held).** Not addressed. A grep of `packages/core/src/backlog` finds amend tests for `editCriteria` only, and none for the Definition of Done edit.

Both findings are still open, so this review blocks.

## 1. Acceptance criteria and Definition of Done gaps

**Red: the adapter still cannot amend a Definition of Done item, which acceptance criterion 1 requires (it also touches acceptance criterion 4, editing a default-derived item changes only that task).**
- Expected: add, amend and remove, with a number and text check.
- Actual: add and remove only.
- The design section "Operator changes to requirements and the task file" says an operator's changed should becomes a replacing should. Without amend, Factory cannot write that change to a Definition of Done item in place.
- The design note rejects the second alternative because it "loses the checks of later items unless restored in a second call". A second `task edit` call with `--check-dod`, made inside the same lock and before the single commit, would restore those checks. The CLI does not rule that out.
- Disagreement with verify: verify called criterion 1 a qualified pass. Against the task text it fails, because the criterion still says "amend".
- Fix, either:
  - (a) get the operator's approval on record and have Factory reword criteria 1 and 5 on the task to drop "amend"; or
  - (b) implement amend. Remove item N and every later item with `--remove-dod`. Re-add the new text and the later items in order with `--dod`. Then restore the original checks with `--check-dod` in a follow-up call. Do all of this inside one lock and one commit, and add unit and real-CLI tests.

**Red: no test covers amend, which acceptance criterion 5 lists.** Disagreement with verify: verify called this a qualified pass; I call it a fail. Fix: add amend tests covering a mismatch, order kept, checks kept, and a run against the real CLI. The alternative is to reword the criterion with recorded approval.

**Yellow: Definition of Done item 1 (review systemArchitecture.md and repoStructure.md) is incomplete.** systemArchitecture.md is updated. Nothing in the diff or the task records why repoStructure.md needs no update. Fix: say in the final summary that the change adds no files or modules, so repoStructure.md needs no update.

**Green: Definition of Done item 3 (tests pass; paste the summary line).** Verify's log shows core "Tests 1123 passed | 3 skipped (1126)", daemon 271 and web 396. The task notes are empty. Fix: put those lines in the final summary so Factory records them.

The tests and verify's real-CLI run support acceptance criteria 2 (write held while off base), 3 (config never read or changed) and 4 (as far as removal goes).

## 2. Project CLAUDE.md and AGENTS.md rules

The worktree has no AGENTS.md, so the project CLAUDE.md and the user's global rules apply.

- **AskUserBeforeChangingRequirements (ask before dropping a requirement):** broken until shown otherwise (red). The diff drops amend, a required capability. The only evidence of approval is the implementer's own line in a design doc, and the task criteria are unchanged.
- **DesignsAreTheRecord (design decisions and rejected alternatives go in the design doc):** met. The alternatives are in run-statements.md, and the diff adds no Backlog decision record.
- **NoMagicValues (important values go in named constants):** met. `DOD_COMMIT_SUBJECT` is a constant.
- The diff does not write Backlog files. I found no other rule breaks.

## 3. Changes the task did not ask for

- `commitTaskFile` now takes the commit subject as a parameter, and `DOD_COMMIT_SUBJECT` is exported. Harmless.
- backlog-md-facts.md records the probed `--dod` and `--remove-dod` behaviour. Harmless and useful.
- `dodEditArgs` skips a removal whose text is also being added, so a caller cannot reset an item's check by removing and re-adding it. Harmless.
- The diff deletes no code or comments and adds no dependencies.

## 4. What the verification plan missed

- Plan scenario 2 (amend) was not run, because the method does not exist.
- No plan step confirms that the operator approved dropping amend. Verify accepted the implementer's design note as the record.
- Verify did not rerun `pnpm -r typecheck` or lint, which the plan called for "if the repo defines them".

## 5. Bugs, error handling and test strength

- Error handling matches `editCriteria`. The adapter re-reads the task on each lock retry, drops an unreadable task on replay, and raises `BacklogCheckoutError` when the commit fails, so a held write stays queued. Tests cover all three.
- The unit test for config isolation checks only the exec arguments, so it would not catch a direct file read. The real-CLI test's byte-for-byte compare of config.yml and a clean grep of non-test source cover that gap.
- I found no new bugs in the add and remove logic. Removal numbers are sorted and refer to the list before the edit, which matches the probed CLI behaviour.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-122.8?run=82
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-14T02:50:40Z

---

executor: factory
run: 82
plan: waiting for approval

---

author: factory
created: 2026-12-14T02:51:52Z

---

executor: factory
run: 82
plan: approved by web

---

author: factory
created: 2026-12-14T02:51:53Z

---

executor: factory 6de2aaa-dirty
run: 82
starting: implement

---

author: factory
created: 2026-12-14T02:52:18Z

---

executor: factory
run: 82
question: Probing the real backlog CLI (1.57.4) shows `backlog task edit` has no replace-all flag for Definition of Done: only `--dod <text>` (add), `--remove-dod <n>` (remove, numbers refer to the pre-edit list, can be combined with `--dod` in one call, other items keep their checks), `--check-dod`/`--uncheck-dod`. There is no `--clear-dod` or `--definition-of-done`. The plan said to ask before accepting this. So an in-place amend is not possible directly. Options for amend:
A) Amend = `--remove-dod n` + `--dod newText`: the item moves to the end of the list and loses its checked state; other items keep theirs. Simple, one CLI call. (My recommendation: it is the least destructive and keeps the check on all other items.)
B) Amend keeps order by removing the item and every item after it, then re-adding the new text and the later items in order: order is preserved but the amended item and all later items lose their checks.
C) Drop amend from this task (add/remove only) and change acceptance criterion 1.
Which do you want? If A or B, I will proceed with the rest of the plan unchanged and document the behaviour in backlog-md-facts.md and run-statements.md.

---

author: factory
created: 2026-12-14T02:54:00Z

---

executor: factory
run: 82
reply: C

---

author: factory
created: 2026-12-14T03:23:32Z

---

executor: factory
run: 82
merged: 5d58ae2f846b510a51ff686dda0faa194b0328f3
branch: feature/TASK-122
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 82 (branch factory/TASK-122.8-r1) into feature/TASK-122 as commit 5d58ae2f846b510a51ff686dda0faa194b0328f3.

Round 1:
Changed: Added `BacklogAdapter.editDefinitionOfDone(taskId, {remove, add})` in packages/core/src/backlog/adapter.ts, with a new `edit-dod` write type in queue.ts, an exported `dodEditArgs` and a `DOD_COMMIT_SUBJECT` constant. Per your answer (option C), it removes and adds items only, with no amend. `commitTaskFile` now takes the commit subject. The write is held off base and replays in order. It commits only the task file, and it never reads or writes the project config. Docs updated: systemArchitecture.md (adapter bullet), run-statements.md (gap table row marked done), factory-design.md (one sentence), backlog-md-facts.md (Definition of Done CLI facts). repoStructure.md needs no change because no file was added. The work is committed on the branch.
Verified: `pnpm -r typecheck` passed. `pnpm --filter @factory/core exec vitest run src/backlog` passed with 79 tests, including the new fake-exec cases and two real-CLI integration tests. Full `pnpm -r test` passed: web 396 passed; core 1123 passed, 3 skipped; daemon 271 passed. The real-CLI test used a scratch repo with `definition_of_done` defaults in its config. It showed that task A's changes left task B and the config file unchanged, that checks on other items were kept, that `git status` was clean, and that HEAD's subject was the DoD commit. It also showed that a replay or a text mismatch made no change and no extra commit, and that a held write applied after checkout returned to main. I did not run the separate script against the built `dist` package; the integration test covers the same scenarios against the real binary.
Left: Acceptance criterion 1 still says "add, amend and remove", and the Backlog CLI cannot amend a Definition of Done item in place. Factory should reword that criterion and acceptance criterion 5 to drop "amend", since I can't edit task files. The operator input on the page that calls this method is a later build step.

Round 2:
Changed: I did not add amend, and I fixed the idempotency bug. In `dodEditArgs` (adapter.ts), a removal is now skipped when its text is also in the add list. So `{remove:[{1,'a'}], add:['a']}` makes no edit, clears no check and makes no commit on replay. I replaced the unit test that expected remove plus re-add with one that expects no edit. In run-statements.md I added the reviewer's route (remove the item and every later item, re-add them in order, restore checks with `--check-dod`) to the rejected alternatives. The same note now says the operator chose to drop amend, and that acceptance criteria 1 and 5 lose "amend". It is committed.
Verified: `pnpm -r typecheck` and `pnpm --filter @factory/core exec vitest run src/backlog` both passed (exit 0). The full `pnpm -r test` passed (exit 0); its summary lines are: web 396 passed; core 1123 passed, 3 skipped (1126); daemon 271 passed. repoStructure.md needs no update, because this change added no files or modules.
Left: I disagree with the two red findings about amend. Backlog's CLI has no replace-all flag for Definition of Done, so an in-place amend is impossible. In the implement step I asked the operator and offered three options: A, remove plus re-add (moves the item to the end and loses its check); B, remove the item and every later item and re-add them in order (keeps order, loses the later checks); C, drop amend. The operator replied "C". That reply is in this session's history, which the reviewer did not see. Adding amend now would override an explicit decision. If the reviewer's route is still wanted (it restores the earlier checks), that needs a new operator decision. Factory still needs to reword acceptance criteria 1 and 5 to drop "amend", because I cannot edit task files. Until then, a review that checks the criteria literally will keep flagging amend.

Round 3:
Changed: Nothing changed this round. I did not add amend, because the operator already decided against it and I can't treat that as open.
Verified: I re-ran `pnpm -r typecheck` and the src/backlog tests on the unchanged code, and both passed (exit 0). Full `pnpm -r test` last passed in round 2 with no code change since: web 396 passed; core 1123 passed, 3 skipped (1126); daemon 271 passed. repoStructure.md needs no update, because this change added no files or modules. systemArchitecture.md was updated.
Left: The two red findings about amend (acceptance criteria 1 and 5) stay open until Factory rewords those two criteria to drop "amend". I can't edit task files. The operator approved dropping amend in this session. When the CLI turned out to have no replace-all flag for Definition of Done, I called ask_operator and offered three options: A, remove plus re-add at the end (loses the check); B, remove the item and every later item and re-add them in order; C, drop amend from this task and change acceptance criterion 1. The operator replied with the single word "C". That exchange is in Factory's run record for the implement step, not in the task file, so the reviewer could not see it. Building amend now (the reviewer's option b) would override that reply, so I won't do it without a new operator decision. If the operator now wants amend, the work is to remove the item and the later ones, re-add them, restore the earlier checks, and test it against the real CLI.

Review: blocked merging. The diff is unchanged since round 2. The Definition of Done edit still cannot amend an item, and no test covers amend, while acceptance criteria 1 and 5 still require both. The only record that the operator agreed to drop amend is the implementer's own note in run-statements.md, so the review still blocks.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-1-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
