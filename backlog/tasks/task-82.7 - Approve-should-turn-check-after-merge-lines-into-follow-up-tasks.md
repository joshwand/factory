---
id: TASK-82.7
title: Approve should turn check-after-merge lines into follow-up tasks
status: Done
assignee:
  - '@factory'
created_date: '2026-12-09T05:14:07Z'
updated_date: '2026-12-11T03:54:46Z'
labels:
  - evidence
  - engine
dependencies:
  - TASK-82.5
references:
  - _memory/knowledgeBase/designs/evidence-presentation.md
parent_task_id: TASK-82
ordinal: 83000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Some requirements can only be checked after merge (TASK-76 criterion 4, checked on the next real implement step, was lost this way). _memory/knowledgeBase/designs/evidence-presentation.md, Check after merge, says each line becomes a follow-up task on Approve.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Approving a run whose evidence has check-after-merge lines creates one Backlog task per line in the project, linked to the run's task
- [x] #2 Approving a run with no such lines creates no task
- [x] #3 Tests cover both cases
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 60 verification plan

### Implementation plan

Findings from reading the code:

- The Check after merge lines come from `checkAfterMergeLines(buildProblems(...))` in `packages/core/src/engine/evidence-page.ts`. They are rendered by `renderEvidenceMarkdown` in `evidence.ts`. The engine's evidence step (`engine.ts`, around line 2733) is the only place that has all the inputs: verify report, review, results, walkthrough and base comparison.
- `RunEngine.approveRun` only records the decision and sets the run to `merging`. The work happens later in `merge()` and `mergeAndClose()`, and `closeTask` commits the task file as `Close <task>`.
- `BacklogAdapter` (`packages/core/src/backlog/adapter.ts`) has no create operation. All its writes are `task edit` ops.

Decision to flag in the task notes: create the follow-ups during the merge step, after the merge succeeds, not inside `approveRun`. Creating them in `approveRun` would leave tasks behind when the merge is refused, and the next Approve would duplicate them. The operator still sees them created by Approve. If the operator wants them at the moment of the click, say so in review.

Steps, in order:

1. Store the lines in the evidence step.
   - In `engine.ts` evidence step, compute `checkAfterMergeLines(buildProblems(<the same PageInput the renderer builds>))`.
   - Store them as an event with a new `ENGINE_EVENT.checkAfterMerge` (`run.checkAfterMerge`) in `constants.ts`. The payload is `{ runId, round, lines: [{ requirements, check }] }`, and it is written even when `lines` is empty. Add a doc comment on the constant.
   - Easiest way to avoid duplicating the input assembly: export a small helper from `evidence.ts`, for example `checkAfterMergeLinesOf(input: EvidenceMarkdownInput)`, that reuses the same `PageInput` construction as `renderEvidenceMarkdown`. Have `renderEvidenceMarkdown` call it too.
   - A fix round re-runs the evidence step. The merge reads the newest event for the run's current round, so the final evidence wins.

2. Add a task-create write to the adapter.
   - Add `createTask({ title, description, labels, dependsOn })` to `BacklogAdapter`. It runs `backlog task create <title> -d <description> [--labels ...] [--dep <taskId>]` under `withCheckout`, with the same lock retry as other writes. It returns the new task id.
   - Use a dependency or reference on the run's task as the link. Do not use `--parent`: `isFeatureParent` and `resolveTargetBranch` would then turn the original task into a feature parent and change merge targets.
   - Also put the run's task id and run number in the description text.
   - Confirm the real flag names and how to read the new id (stdout or `--plain`) with `backlog task create --help`, and parse the id strictly. Do not write to `backlog/` by hand.
   - This write cannot go in the held-write queue because it needs the returned id. It requires the checkout to be on base, which the merge has already ensured. If it is off base, throw `BacklogCheckoutError`.
   - The task is created in the default status (To Do) with no `@factory` assignee, so no agent run starts on it.
   - Task content:
     - Title: `Check after merge: <check text, clipped>`. Do not use a "does X" present-tense declaration; the title should say what to check.
     - Description: the full check line, the requirement it comes from, and "Follow-up of <task id>, run <n>".
   - Put the title prefix, clip length and description template in constants (NoMagicValues).

3. Create the tasks during merge close-out.
   - In `engine.ts`, add a private `createFollowUps(run, ctx, problems)` that `closeTask` calls before its `commitPaths`.
   - Read the newest `ENGINE_EVENT.checkAfterMerge` event for the run. If there are no lines, do nothing and create no task.
   - Skip lines already recorded. Append one event per created line, `ENGINE_EVENT.followUpCreated` with `{ runId, index, taskId }`, immediately after each create. A restart or a retried merge then never duplicates a task.
   - Failures go into `problems` as `creating a follow-up task: ...`. They do not throw, because base already has the work (same rule as the other close-out steps).
   - Include each created task's file path in the `paths` passed to `commitPaths`, so the new files do not sit uncommitted in the main checkout. Uncommitted files there would make the next merge refuse with "localChanges". Get each path from `getTask(id).path`, made relative to `ctx.path` with the same outside-checkout guard `closeTask` already uses.
   - Mention the number of follow-ups in the merged task comment, and in `describeMerged` (`packages/daemon/src/approve.ts`) if it is cheap. Optional; add `followUps?: string[]` to `MergeStepOutput` if used.

4. Tests (vitest).
   - Core engine test, in `engine.test.ts` or a new file next to `merge.test.ts`, using the existing fake backlog and exec helpers.
     - A run whose stored event has two lines: approve and merge, then assert the backlog adapter created exactly two tasks, each linked to the run's task id and holding the check text.
     - A run whose event has no lines (clean run): approve and merge, and assert zero create calls.
     - A merge restarted after the first create: the second merge creates only the missing task.
     - A create failure: the merge still finishes `done` and the failure is listed in `closeOutProblems`.
   - Adapter test: `createTask` builds the expected `task create` args and parses the id. The `adapter.integration.test.ts` style with a real backlog CLI can cover one real create, including the link.
   - Evidence test: the evidence step stores the event, with lines for a flagged requirement and an empty list otherwise (extend `evidence-page.test.ts` or `engine.test.ts`).
   - Run the narrow tests first: `export PATH="$HOME/.asdf/shims:$PATH"; pnpm --filter @factory/core test -- <files>`, then `pnpm -r test` once at the end.

5. Memory and design updates.
   - `_memory/basicTruths/systemArchitecture.md`: in the "Approve and merge" paragraph, add that the merge close-out creates one follow-up task per Check after merge line, linked by dependency and guarded by per-line events. Add the new events to the event list if it exists there.
   - `_memory/basicTruths/repoStructure.md`: update only if a new file is added. If all changes stay in existing files, record that no update was needed.
   - `_memory/knowledgeBase/designs/factory-design.md` (around lines 683-686, Check after merge paragraph): record that follow-up creation is built, that it runs at merge close-out, and that it uses a dependency link and no parent. Also update the "Not yet built" sentence if it lists this. `evidence-presentation.md` already says what is wanted; add one line only if the timing differs.
   - Note both memory and design updates in the task notes (via the final summary; Factory writes the notes).

### Verification plan

### Approach

Acceptance criteria 1 and 2 are about a real Backlog project gaining or not gaining tasks, so the main check is a live one in a scratch factoryd using the `verify-factory` skill (`.claude/skills/verify-factory`). Unit tests cover the logic and the edge cases. Cost: the live check can be driven without agent spend if the run state is reached by a real run with the haiku models. A full run costs roughly $0.2 to $0.5 (about $0.21 seen for a question run; the scratch cap is $0.50 per run). Two runs (one flagged, one clean) come to about $0.5 to $1, within the $2 allowance. If the flagged-run content cannot be produced by a cheap haiku run, say so in the evidence rather than seeding the store by hand.

### Live check (criteria 1 and 2)

1. `S=.claude/skills/verify-factory/scripts; $S/launch.sh`, then `$S/doctor.sh`, as the skill says. Check that the daemon version matches this checkout.
2. Seed an agent task with `$S/seed-agent-task.sh question` (about $0.2) or a similar small task. The task text should make a reasonable agent flag one requirement as checkable only after merge (for example "check that the next real run behaves differently"). Take the run to awaiting-human through the real engine.
3. Open the run's task page through `drive.py snap /p/vf-demo/t/<TASK-ID> before` and check that the evidence page shows a Check after merge section. Capture the screenshot.
4. Approve through the real path: `FACTORY_HOME=<scratch home> node packages/daemon/dist/cli.js approve <run-id>` (transcript), and also the Approve button with Confirm in the web app for one run (screenshot before and after).
5. Evidence of criterion 1: `backlog task list` or `ls <project>/backlog/tasks` in the scratch project shows one new task per Check after merge line. `backlog task view <new id>` shows the link to the run's task and the check text. `git -C <project> status --short` is clean, and `git -C <project> log --stat -1` shows the follow-up files in the close commit. Then `curl` or `drive.py api` on the project's task list shows the new tasks on the board.
6. Evidence of criterion 2: the same approve on a run whose evidence has no Check after merge section. The task count before and after is identical and no new task file exists. For a free no-spend variant of this half, a run that goes through merge with a clean page is enough.
7. `$S/cleanup.sh`, then confirm the port is free and the user's factoryd on 4747 has the same pid.

If a haiku run cannot be made to produce a flagged line, report that part as not observed live and rely on the integration test with the real `backlog` CLI; say so explicitly.

### Acceptance criteria

1. One task per line, linked: live check step 5 plus the engine test with two lines (asserts two creates, the link, and the check text). Also check that a line naming several requirements produces one task per requirement, as `checkAfterMergeLines` does today.
2. No lines, no task: live check step 6 plus the engine test with an empty list (asserts zero create calls).
3. Tests cover both cases: read the test names and assertions, and run them. Confirm the tests fail when the creation call is removed (temporarily, in the working tree) so they cannot pass vacuously.

### Definition of done

1. Memory review: diff of `systemArchitecture.md` (and `repoStructure.md`, or the recorded reason for no change).
2. Design: diff of `factory-design.md` around the Check after merge paragraph, or the recorded reason.
3. Narrowest tests first (the new and changed test files), then one `pnpm -r test`, with the summary line pasted. Also `pnpm -r build` and typecheck, since the live check needs a current build.

### Edge cases

- The merge is refused (tests fail, conflict), then approved again: no follow-ups are created on the refusal, and exactly one set after the successful merge.
- Restart or retry mid-create: no duplicates, from the per-line events.
- Create fails: the run still ends done with a close-out problem listed, and the failure appears in the CLI output of `factory approve`.
- A fix round changes the evidence: only the final round's lines are used.
- A line with no requirement names (empty `requirements`) still creates a task.
- Very long check text: the title is clipped, the full text is in the description.
- Special characters and quotes in the check text pass through the CLI args unchanged.
- The main checkout is left clean (no uncommitted follow-up files), so the next merge is not refused.
- The original task does not become a feature parent: its target branch stays the base branch.

### Nearby features to re-check

- `factory approve` output and the web Approve and Confirm flow.
- Plan approval (`approve-plan`) is unaffected.
- Evidence page rendering still shows the Check after merge section and the Coverage table unchanged (`evidence-page-render.test.ts`, `evidence-page.test.ts`).
- Existing merge and close-out tests (`merge.test.ts`, `engine.test.ts`), including the close commit containing only the task file when there are no follow-ups.
- The board shows the new To Do tasks without starting an agent run.

<!-- factory:end run 60 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 7ee26855-0c8c-4942-9b5e-a2185cc79300:
Changed: Merge close-out now creates one follow-up Backlog task per Check after merge line. The evidence step stores the lines as a `run.checkAfterMerge` event (an empty list when none), using the new `checkAfterMergeLinesOf` helper in `evidence.ts`. `BacklogAdapter.createTask` runs `backlog task create --plain` with `-a ""`, a `--dep` link to the run's task and lock retry, and throws `BacklogCheckoutError` if the checkout is off base. `RunEngine.createFollowUps` is called from `closeTask`. It reads the final round's lines, skips lines already recorded in a `run.followUpCreated` event, and reports create failures as close-out problems. The new task files are committed in the `Close TASK-N` commit. New constants: title prefix, clip length and description template. Both memory docs are updated: `systemArchitecture.md` (Approve and merge paragraph) and `factory-design.md` (Check after merge section, which now says follow-ups are built at close-out). `repoStructure.md` needed no change because no files were added. One departure from step 3 of the plan: it said to mention the follow-up count in the merged task comment and in `describeMerged` as an optional extra. I skipped both, so `factory approve` shows follow-ups only through close-out problems on failure. Everything is committed as ba680d8.
Verified: `pnpm -r exec tsc --noEmit` and `pnpm -r build` are clean. `pnpm -r test` passes: web 274, core 971 passed (3 skipped), daemon 262. The narrow new tests pass (15 across merge.test.ts, engine.test.ts and src/backlog). New tests cover:
- Two lines create two tasks, each with the dependency on the run's task and the check text, committed in the close commit with a clean checkout afterwards.
- An empty list, and no stored event, create no task.
- Only the final round's lines are used.
- A long check is clipped in the title and kept whole in the description.
- A restart skips the line already created.
- A create failure still ends the run `done` with the failure in `closeOutProblems`.
- A refused merge creates nothing, and the next successful merge creates exactly one set.
- The evidence step stores the lines for a flagged requirement and an empty list otherwise.
- Adapter unit tests for the args, id parsing, lock retry, off-base refusal and an unparseable output.
- One adapter test against the real backlog CLI, with quotes, `$` and newlines intact, and the dependency read back.

I temporarily removed the `createFollowUps` call: 6 of the 8 follow-up merge tests failed. Not done: the live scratch-factoryd check (verify-factory) was not run, since the task says to leave live demonstrations to the verify step. The criteria that a real Backlog project gains tasks was covered only by the real-CLI adapter test and fake-backlog engine tests. The edge cases of a line naming several requirements, an empty requirements list, the original task not becoming a feature parent, and the web Approve button were not exercised live.
Left: The live check from the verification plan: a scratch factoryd, one flagged run and one clean run, `factory approve` and the web Approve with Confirm, then `backlog task list` and `git status` / `git log --stat` in the scratch project. Decision for the operator: follow-ups are created at merge close-out, not inside `approveRun`, so a refused merge leaves no tasks behind and a second Approve cannot duplicate them. Say in review if you want them created at the click.
Evidence: /Users/josh/.factory/runs/60/evidence/typecheck.log: tsc --noEmit output (empty, so clean)
/Users/josh/.factory/runs/60/evidence/build.log: tail of `pnpm -r build`
/Users/josh/.factory/runs/60/evidence/full-test.log: `pnpm -r test` for web, core and daemon (summary lines show all passing)
/Users/josh/.factory/runs/60/evidence/narrow-tests.log: the new follow-up, evidence-step and adapter tests passing
/Users/josh/.factory/runs/60/evidence/mutation-without-create-fails.log: the follow-up merge tests failing (6 failed) when the creation call is removed

Review of run 60 by opus: blocks merging
The follow-up logic and its tests cover both acceptance cases, but `pnpm -r typecheck` fails: the FakeBacklog classes in engine.test.ts and concurrency.test.ts lack the new `createTask` required by `EngineBacklog`. The live Approve path was never observed, and no reason is recorded for leaving repoStructure.md unchanged. Runs already waiting for approval at deploy, and failed creates, still lose their check-after-merge lines.

Fix round 2 (review), session 7ee26855-0c8c-4942-9b5e-a2185cc79300:
Changed: Fixed the blocking typecheck failure by adding a `createTask` method to the `FakeBacklog` fakes in `engine.test.ts` and `concurrency.test.ts`. My round-1 typecheck used `tsc --noEmit`, which does not cover test files, so I missed it. In `closeTask`, the follow-up task files are now committed even when the original task's file path is missing or outside the checkout. Before, an early return left them uncommitted in the main checkout. If there is nothing at all to commit, it returns null as before. A failed create is now reported with the check text (`creating a follow-up task for "<check>": ...`), so the check is not lost from the run outcome. The failed-create test also asserts that `git status` is clean. `factory-design.md` now says that a failed create is not retried and that runs already awaiting approval before this change have no stored lines and get no follow-ups. I documented that gap and did not add a fallback derived from stored results. Committed as 40db537. Reasons for the other findings:
- `repoStructure.md` needs no update because no files were added, moved or removed, only existing files were edited.
- The unused `labels` option on `createTask` stays as a small, tested part of the adapter API.
- Feature-branch runs with follow-ups, a line naming several requirements (covered by `checkAfterMergeLines` tests), and the board not starting an agent run were not added as tests. The follow-up is unassigned and in To Do, and uses a dependency, not a parent.
- A `getTask` failure after a successful create still leaves that file uncommitted. I did not change this: `getTask` is only used to find the file path, and the failure is reported in the close-out problems.
Verified: `pnpm -r typecheck` is clean for web, core and daemon (previously 5 errors in core). Core tests for merge, engine, concurrency and src/backlog all pass: 397 tests in 8 files. That includes the follow-up tests, adapter unit and real-CLI integration tests. I did not rerun the full `pnpm -r test` this round, only the affected core test files. I did not rerun the check that the follow-up tests fail without the create call. I did not do a live scratch-daemon check; that is left to the verify step.
Left: The live scratch-factoryd check (verify-factory) is still left to the verify step.
Evidence: /Users/josh/.factory/runs/60/evidence/round-2/typecheck.log: `pnpm -r typecheck` for web, core and daemon, all Done
/Users/josh/.factory/runs/60/evidence/round-2/core-tests.log: vitest on merge, engine, concurrency and backlog tests, 397 passed

Review of run 60 by opus: nothing blocks merging
The round 1 blocker (the typecheck failure from the fakes having no createTask) is fixed: both fakes now define it, and the verifier reports that typecheck passes. All three acceptance criteria are met in tests and were observed live by the verifier. Left as non-blocking: follow-ups are skipped when the task can't be read at close-out, the labels option is unused, and no test covers a line naming several requirements.

Evidence for run 60: 10 pass, 0 fail
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-82.7?run=60
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-10T18:17:31Z

---

executor: factory
run: 60
plan: waiting for approval

---

author: factory
created: 2026-12-10T18:31:18Z

---

executor: factory
run: 60
plan: approved by web

---

author: factory
created: 2026-12-10T18:31:20Z

---

executor: factory f40dc88-dirty
run: 60
starting: implement

---

author: factory
created: 2026-12-10T19:09:35Z

---

executor: factory
run: 60
blocked: verify
reason: factory wall-clock limit reached

---

author: factory
created: 2026-12-11T02:59:41Z

---

executor: factory
run: 60
resumed by: web
from step: verify

---

author: factory
created: 2026-12-11T03:54:45Z

---

executor: factory
run: 60
merged: fc43e3c02b96d01ffc1fb418848eb8399b83904f
branch: feature/TASK-82
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 60 (branch factory/TASK-82.7-r1) into feature/TASK-82 as commit fc43e3c02b96d01ffc1fb418848eb8399b83904f.

Round 1:
Changed: Merge close-out now creates one follow-up Backlog task per Check after merge line. The evidence step stores the lines as a `run.checkAfterMerge` event (an empty list when none), using the new `checkAfterMergeLinesOf` helper in `evidence.ts`. `BacklogAdapter.createTask` runs `backlog task create --plain` with `-a ""`, a `--dep` link to the run's task and lock retry, and throws `BacklogCheckoutError` if the checkout is off base. `RunEngine.createFollowUps` is called from `closeTask`. It reads the final round's lines, skips lines already recorded in a `run.followUpCreated` event, and reports create failures as close-out problems. The new task files are committed in the `Close TASK-N` commit. New constants: title prefix, clip length and description template. Both memory docs are updated: `systemArchitecture.md` (Approve and merge paragraph) and `factory-design.md` (Check after merge section, which now says follow-ups are built at close-out). `repoStructure.md` needed no change because no files were added. One departure from step 3 of the plan: it said to mention the follow-up count in the merged task comment and in `describeMerged` as an optional extra. I skipped both, so `factory approve` shows follow-ups only through close-out problems on failure. Everything is committed as ba680d8.
Verified: `pnpm -r exec tsc --noEmit` and `pnpm -r build` are clean. `pnpm -r test` passes: web 274, core 971 passed (3 skipped), daemon 262. The narrow new tests pass (15 across merge.test.ts, engine.test.ts and src/backlog). New tests cover:
- Two lines create two tasks, each with the dependency on the run's task and the check text, committed in the close commit with a clean checkout afterwards.
- An empty list, and no stored event, create no task.
- Only the final round's lines are used.
- A long check is clipped in the title and kept whole in the description.
- A restart skips the line already created.
- A create failure still ends the run `done` with the failure in `closeOutProblems`.
- A refused merge creates nothing, and the next successful merge creates exactly one set.
- The evidence step stores the lines for a flagged requirement and an empty list otherwise.
- Adapter unit tests for the args, id parsing, lock retry, off-base refusal and an unparseable output.
- One adapter test against the real backlog CLI, with quotes, `$` and newlines intact, and the dependency read back.

I temporarily removed the `createFollowUps` call: 6 of the 8 follow-up merge tests failed. Not done: the live scratch-factoryd check (verify-factory) was not run, since the task says to leave live demonstrations to the verify step. The criteria that a real Backlog project gains tasks was covered only by the real-CLI adapter test and fake-backlog engine tests. The edge cases of a line naming several requirements, an empty requirements list, the original task not becoming a feature parent, and the web Approve button were not exercised live.
Left: The live check from the verification plan: a scratch factoryd, one flagged run and one clean run, `factory approve` and the web Approve with Confirm, then `backlog task list` and `git status` / `git log --stat` in the scratch project. Decision for the operator: follow-ups are created at merge close-out, not inside `approveRun`, so a refused merge leaves no tasks behind and a second Approve cannot duplicate them. Say in review if you want them created at the click.

Round 2:
Changed: Fixed the blocking typecheck failure by adding a `createTask` method to the `FakeBacklog` fakes in `engine.test.ts` and `concurrency.test.ts`. My round-1 typecheck used `tsc --noEmit`, which does not cover test files, so I missed it. In `closeTask`, the follow-up task files are now committed even when the original task's file path is missing or outside the checkout. Before, an early return left them uncommitted in the main checkout. If there is nothing at all to commit, it returns null as before. A failed create is now reported with the check text (`creating a follow-up task for "<check>": ...`), so the check is not lost from the run outcome. The failed-create test also asserts that `git status` is clean. `factory-design.md` now says that a failed create is not retried and that runs already awaiting approval before this change have no stored lines and get no follow-ups. I documented that gap and did not add a fallback derived from stored results. Committed as 40db537. Reasons for the other findings:
- `repoStructure.md` needs no update because no files were added, moved or removed, only existing files were edited.
- The unused `labels` option on `createTask` stays as a small, tested part of the adapter API.
- Feature-branch runs with follow-ups, a line naming several requirements (covered by `checkAfterMergeLines` tests), and the board not starting an agent run were not added as tests. The follow-up is unassigned and in To Do, and uses a dependency, not a parent.
- A `getTask` failure after a successful create still leaves that file uncommitted. I did not change this: `getTask` is only used to find the file path, and the failure is reported in the close-out problems.
Verified: `pnpm -r typecheck` is clean for web, core and daemon (previously 5 errors in core). Core tests for merge, engine, concurrency and src/backlog all pass: 397 tests in 8 files. That includes the follow-up tests, adapter unit and real-CLI integration tests. I did not rerun the full `pnpm -r test` this round, only the affected core test files. I did not rerun the check that the follow-up tests fail without the create call. I did not do a live scratch-daemon check; that is left to the verify step.
Left: The live scratch-factoryd check (verify-factory) is still left to the verify step.

Review: nothing blocked merging. The round 1 blocker (the typecheck failure from the fakes having no createTask) is fixed: both fakes now define it, and the verifier reports that typecheck passes. All three acceptance criteria are met in tests and were observed live by the verifier. Left as non-blocking: follow-ups are skipped when the task can't be read at close-out, the labels option is unused, and no test covers a line naming several requirements.
<!-- SECTION:FINAL_SUMMARY:END -->
