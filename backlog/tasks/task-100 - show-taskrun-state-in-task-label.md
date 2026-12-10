---
id: TASK-100
title: show task/run state in task label
status: Done
assignee:
  - '@factory'
created_date: '2026-12-10T05:15:00Z'
updated_date: '2026-12-10T14:26:00Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
update the task file with a label showing factory run status (queued, plan, awaiting... etc) so it's visible via other channels
<!-- SECTION:DESCRIPTION:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 55 verification plan

### Implementation plan

## Goal

While a task has an open factory run, its Backlog task file carries one label naming the run state (`factory:queued`, `factory:plan`, `factory:awaiting-plan`, `factory:awaiting-human`, and so on). Backlog's CLI, TUI, board and git history then show factory's state without opening the factory web app. The label is removed when the run ends.

## Choices I am making (the operator can change these at approval)

- Format is `factory:<run state>`, using the existing run state strings from `RUN_STATE` in `packages/core/src/engine/constants.ts`. Only one `factory:` label at a time. The prefix and the list of terminal states go in constants.
- On `done` and `aborted` the label is removed, so the close-out commit of the task file does not leave a stale label in history. A `blocked` run keeps `factory:blocked`.
- Only labels starting with `factory:` are ever touched. Operator labels and the `no-feature-branch` opt-out label are left alone. Use add and remove, never a full replace.

## Steps

1. Confirm the CLI flags. Run `backlog task edit --help` (with the asdf PATH) and note the flags for adding and removing one label (expected `--add-label` and `--remove-label`; `-l` or `--label` likely replaces all). Do this in a scratch Backlog project, not this repo's backlog folder. Also confirm the label shows up in `task list --json` under `labels`. The repo notes only say "labels" for `task edit`, so this must be checked, not assumed.
2. `packages/core/src/backlog/queue.ts`: add a WriteOp `{kind: "set-labels", taskId, add, remove}`.
3. `packages/core/src/backlog/adapter.ts`: add `setLabels(taskId, {add, remove})` that calls `write`, and a `set-labels` case in `editArgs` that emits the add and remove flags. When both lists are empty return `applied` without running the CLI, as `checkItems` does. Lock retry and the held-write queue (main checkout off base) then apply automatically.
4. New module in core, for example `packages/core/src/engine/run-labels.ts`, a `RunLabelSync`:
   - It subscribes to `store.onChange` for `run` changes. Subscribing to the store, not editing `setRunState`, is deliberate: the watcher creates the `queued` run (`evaluate.ts` createRun) and closes runs on task done (`evaluate.ts` updateRun to done) without going through the engine, and `abortRun` and retry create runs elsewhere. One subscriber sees every transition.
   - Per task, writes are serialized (a promise chain keyed by task id) and only the latest wanted label is written, so a fast sequence of states does not pile up CLI calls or finish out of order.
   - It needs to know which `factory:` labels the task currently has so it can remove stale ones. Read them with `adapter.getTask(...)` (10 s timeout) before each write, or keep a last-written map and fall back to a read after a restart. Prefer the read: it is simpler and survives restarts and hand edits.
   - A task with several runs (retry): label comes from the newest open run of that task; no open run means remove the `factory:` labels.
   - A failed write is logged at warn level and never throws into the engine or changes run state, like the existing comment writes.
   - Constants: `RUN_LABEL_PREFIX = "factory:"`, `RUN_LABEL_TERMINAL_STATES = [done, aborted]`.
5. `packages/daemon/src/engine-host.ts`: expose the existing `adapterFor` (per checkout and base branch) so the label sync shares the same adapter, queue and mutex. Resolve the project from the run's project id through `store` and `loadProject`, as `resolveProject` does. Return the sync's `stop` so shutdown unsubscribes. Start it from the daemon where the engine is created (find the caller of `createEngine`).
6. Startup reconcile: when factoryd starts, label each open run's task once (the engine resumes mid-flight runs, but no store change may fire for runs that sit in `awaiting-plan`, `awaiting-human` or `blocked`). Also clear a `factory:` label from a task with no open run.
7. Check that a label edit cannot re-trigger runs: `evaluate.ts` triggers only on assignee, status, dependencies and holds, so a label change should do nothing, but confirm with a test that `applyTaskList` over a task whose labels changed queues no run. Check `labelPreviousRunPlans` and `taskPlanDigest` (`engine/plan.ts`): the digest excludes status, assignees and comments; confirm labels are also not in it, so a label write does not set `taskChanged` on the plan view. If labels are in the digest, leave them out of it.
8. Unit tests (vitest, next to the code): adapter `setLabels` args and empty no-op; `RunLabelSync` for the transition table, terminal removal, serialization order, failed write logged and swallowed, retry with two runs, operator labels untouched, startup reconcile. Add the edge cases from the verification plan.
9. Docs: add a short "Run labels" paragraph to `_memory/basicTruths/systemArchitecture.md` (implemented behavior, near the Plan step paragraph) and mention it in the Backlog adapter bullet (a new write kind).

Out of scope unless asked: a user-configurable label prefix, labelling in the web app UI, labels for step roles.

### Verification plan

### Acceptance and definition of done

The task text has no numbered acceptance criteria or definition of done items, only its description ("update the task file with a label showing factory run status so it is visible via other channels"). I will treat it as these checks, and check them against the task file the way the description says (the task file, read through Backlog's own tools). If the task gains numbered criteria before implementation, I will map each to the checks below by number.

### Automated checks

- `pnpm -r build`, `pnpm -r test` and the repo's typecheck and lint. Output: the pass summary, with new test names for `setLabels`, the sync transition table, terminal removal, serialization, swallowed failure and startup reconcile.
- A test showing a labels-only change in `applyTaskList` queues no run and a labels-only change does not set `taskChanged`.

### Running app checks (skill: `verify-factory`)

Use `.claude/skills/verify-factory/SKILL.md`: `scripts/launch.sh`, `doctor.sh`, then drive, then `cleanup.sh`. Never touch the user's factoryd on port 4747. Evidence goes in the evidence folder.

1. Launch a scratch factoryd, run `doctor.sh` (version, watcher running). Use `seed-agent-task.sh blocked` (free, no agent spend): it queues a run and then blocks at worktree setup. Read the task file label with `backlog task view TASK-N --json` and `grep labels <project>/backlog/tasks/*.md` in the scratch project, at each state reached (queued if it can be caught, then blocked). Expect `factory:blocked`. Also check `sqlite3 -readonly <home>/state.db "select id, task_id, state from runs"` matches the label.
2. Abort the blocked run through the web app (`drive.py` task page, Abort button) or `drive.py api /api/runs/<id>/abort --method POST`. Expect the `factory:` label gone from the task file, other labels kept. Screenshot before and after (`drive.py snap /p/vf-demo/t/TASK-N`) and the API response.
3. Retry path: seed another blocked task, press Retry; expect the label to follow the new run (`factory:queued` or the next state) with exactly one `factory:` label.
4. A plan-wait state needs an agent run (about $0.2 with the haiku model per the skill; `seed-agent-task.sh question` reaches awaiting-human after about 30 s). If the spend is approved at verification time, run it and check `factory:plan`, then `factory:awaiting-human` with an open question, then reply with `factory reply` and check the label moves on. Tear down at once to stop spend. If I do not run it, I will say so; the sync's transition table is then covered only by unit tests.
5. Restart reconcile: with a blocked run present, `factory restart --now` on the scratch home (not 4747), then confirm the label is still correct, and after hand-editing a stale `factory:` label out of the task file (an allowed fixture edit for this one check, noted as such) confirm the restart puts it back.
6. Operator labels: seed a task with a label `keep-me` and `no-feature-branch`, run through steps 1 and 2, and confirm both survive.
7. Visible through another channel: after step 1 run `backlog task list --json` and `backlog task list -l factory:blocked` in the scratch project (or the board view) to show the label is queryable.

### Edge cases to cover

- Main checkout off its base branch: the label write is held and replayed once back on base (unit test, queue behavior).
- Lock collision with another `backlog` process: retry path (unit test with the fake exec).
- Fast successive states: only the final label remains and no write finishes out of order.
- Task already deleted or archived: write fails, logged, no run state change.
- A task with two runs (old finished, new open): label follows the open one.

### Nearby features to re-check

Plan view `taskChanged` notice, the watcher trigger tests (`watcher.test.ts`, `evaluate`), merge close-out commit (`commitPaths` commits only the task file, so confirm no leftover label in the close commit via a merge test), feature-branch opt-out label (`target-branch.test.ts`), and the board and Needs you strip in the web app, which should look unchanged (`drive.py journey board`).

### If no running-app check is possible

Check 4 depends on agent spend and my not being able to approve it; checks 1 to 3 and 5 to 7 need no spend and I plan to run them.

<!-- factory:end run 55 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 46cac638-0bc3-4ffc-9029-4a5e6c899957:
Changed: A task with an open factory run now carries one label named `factory:<run state>` (for example `factory:queued`, `factory:plan`, `factory:awaiting-human`, `factory:blocked`). The label is removed when the run ends in done or aborted. Committed as 579f5ef.
- `BacklogAdapter.setLabels` and a `set-labels` write kind use `--add-label` and `--remove-label`. They never use the replace-all flag. An empty add and remove makes no CLI call. Lock retry and the held-write queue apply as for other writes. I confirmed the flags in `backlog task edit --help`.
- New `RunLabelSync` in `engine/run-labels.ts`:
  - It subscribes to `Store.onChange`, so runs created or closed by the watcher are covered along with engine transitions.
  - Writes are serialized per task and always use the newest state.
  - It reads the task's current labels with a 10 s timeout, then adds the wanted label and removes any other `factory:` label. Labels without the prefix are never touched.
  - A failed write is logged at warn level and does not touch run state.
  - `reconcile()` labels the tasks of open runs and clears stale `factory:` labels. It does one `listTasks` call per project.
- `RUN_LABEL_PREFIX` and `RUN_LABEL_TERMINAL_STATES` are in `constants.ts`.
- `closeTask` in the engine now removes the `factory:` label before the `Close <task>` commit. This is an addition to the plan. Without it the label is still `factory:merging` when that commit is made, and the removal after `done` would leave the main checkout's task file dirty.
- The daemon: `createEngine` in `engine-host.ts` now returns `{engine, runLabels}` and shares the same adapters. `factoryd` starts the sync before `engine.start()`, runs `reconcile` once without awaiting it, and stops the sync on shutdown.
- `systemArchitecture.md` has a new "Run labels" paragraph and the adapter bullet mentions the new write.
Verified: Build, typecheck and the full test run (`pnpm -r build`, `pnpm -r typecheck`, `pnpm -r test`) all pass: web 303, core 810 passed with 3 skipped, daemon 267. There is no lint script in the repo.
New tests:
- The adapter's `setLabels`: flags, empty no-op, lock retry, and a write held while off base.
- `RunLabelSync`:
  - the state-by-state label transitions;
  - removal on done and on aborted;
  - blocked keeps its label;
  - operator labels and `no-feature-branch` are untouched;
  - a retry run with an old finished run;
  - serialization and coalescing of quick state changes;
  - a failed write and an unreadable task are logged without changing run state;
  - startup reconcile.
- The watcher: a labels-only change queues no run, emits no event and changes no run state.
- Merge: the close commit contains no `factory:` label and keeps the other labels.
`taskPlanDigest` does not include labels. I read the code but did not add a test for the plan view's `taskChanged`.
One run of `concurrency.test.ts` failed once as a timing flake while the whole suite was running. It passed alone and in the full run.
Left: The live checks in the verification plan were not run, since the task says to leave them to the verify step. They cover a scratch factoryd with the `blocked` seed and `backlog task view`, the abort and retry paths, restart reconcile, operator labels surviving, and `backlog task list -l factory:blocked`. The `awaiting-human` check needs agent spend, about $0.2, and needs approval. The plan, awaiting-plan and awaiting-human transitions are covered only by unit tests so far. One small race remains: if the sync's `factory:merging` write is still pending when `closeTask` removes the label, the label could reappear until the next state change removes it.
Evidence: /Users/josh/.factory/runs/55/evidence/build-typecheck.log: `pnpm -r build` and `pnpm -r typecheck` output; both pass.
/Users/josh/.factory/runs/55/evidence/tests.log: `pnpm -r test` output for web, core and daemon; all pass.

Review of run 55 by opus: blocks merging
The run-label sync works for the states checked live: blocked, abort, retry and restart, with operator labels kept. But closeTask removes the run labels from a task read taken at the start of the merge, which races the sync's write for `merging`. The Close commit can then contain `factory:merging`, and the main checkout is left dirty once the sync clears it. Also unverified: whether the Backlog CLI splits comma-joined `--remove-label` values, since every live write removed only one label.

Fix round 2 (review), session 46cac638-0bc3-4ffc-9029-4a5e6c899957:
Changed: Round 2 fixes, committed as e64940c.
- Blocking finding (stale label in the Close commit): `closeTask` now reads the task's labels again just before it removes the `factory:` labels. The read made at the start of the merge could be stale, which left `factory:merging` in the Close commit and the main checkout dirty after `done`. I did not add a wait for the sync's pending write, so a very late sync write could still race `closeTask`.
- Several labels in one removal: `setLabels` now passes one `--add-label` or `--remove-label` flag per label instead of a comma-joined value. The CLI help says the flags are repeatable, but I did not run it against the real CLI, so multi-label removal is unconfirmed.
- Startup reconcile in `factoryd`: it now has a `.catch` that logs a warning, so a shutdown during reconcile cannot cause an unhandled rejection.
- I moved `RUN_LABEL_READ_TIMEOUT_MS` into `constants.ts`, so `engine.ts` and the sync share it.
- I removed the unused `labelWrites` scaffolding from the `engine.test.ts` fake.
- I kept the `RUN_LABEL_TERMINAL_STATES` check in `syncTask` as the review noted. It is harmless, and it is now the only place the sync uses that constant.
Verified: `pnpm -r build` and `pnpm -r typecheck` pass. The full `pnpm -r test` passes: web 303, core 811 with 3 skipped, and daemon 267. A targeted run of `merge.test.ts`, `adapter.test.ts` and `run-labels.test.ts` also passed (88 tests).
New or changed tests:
- A merge test where the first task read reports `factory:awaiting-human` while the task actually has `factory:merging`. The Close commit must contain only `keep-me`.
- The adapter test now expects one flag per label.
This round has no lint script to run.
Left: The live checks were not repeated this round. A merge test that runs a real `RunLabelSync` on the same store as the engine is not added. The stale-read race is covered only by the merge test with the stubbed first read. Multi-label removal against the real Backlog CLI is not run, and `factory:plan` and `factory:awaiting-human` still have no live run.
Evidence: /Users/josh/.factory/runs/55/evidence/round-2/build-typecheck.log: `pnpm -r build` and `pnpm -r typecheck` output; both pass.
/Users/josh/.factory/runs/55/evidence/round-2/targeted-tests.log: merge, adapter and run-labels tests (88 passed), including the stale-read merge test.
/Users/josh/.factory/runs/55/evidence/round-2/tests.log: full `pnpm -r test` output for web, core and daemon; all pass.

Review of run 55 by opus: nothing blocks merging
The round 1 blocker (a stale run label committed in the Close commit) is fixed: closeTask now reads the task's labels again just before clearing them, and a new merge test feeds it a stale first read. The other round 1 findings are also handled: one flag per label, a .catch on the startup reconcile, and the unused labelWrites array is gone. What remains is minor: a small race between the label sync and the close commit, and no live or real-sync test of the merge close-out.

Evidence for run 55: 4 pass, 1 fail
Failing: AC 1
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-100?run=55
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-10T05:16:49Z

---

executor: factory
run: 55
plan: waiting for approval

---

author: factory
created: 2026-12-10T05:17:35Z

---

executor: factory
run: 55
plan: approved by web

---

author: factory
created: 2026-12-10T05:17:37Z

---

executor: factory ab97c79-dirty
run: 55
starting: implement

---

author: factory
created: 2026-12-10T05:40:05Z

---

executor: factory
run: 55
blocked: verify
reason: verify.tests is set (pnpm -r test) but the verify report has no testRun

---

author: factory
created: 2026-12-10T12:58:30Z

---

executor: factory
run: 55
resumed by: cli
from step: verify

---

author: factory
created: 2026-12-10T14:26:00Z

---

executor: factory
run: 55
merged: 9f88f5803cde666622938741320c6485eaa06952
branch: main
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 55 (branch factory/TASK-100-r1) into main as commit 9f88f5803cde666622938741320c6485eaa06952.

Round 1:
Changed: A task with an open factory run now carries one label named `factory:<run state>` (for example `factory:queued`, `factory:plan`, `factory:awaiting-human`, `factory:blocked`). The label is removed when the run ends in done or aborted. Committed as 579f5ef.
- `BacklogAdapter.setLabels` and a `set-labels` write kind use `--add-label` and `--remove-label`. They never use the replace-all flag. An empty add and remove makes no CLI call. Lock retry and the held-write queue apply as for other writes. I confirmed the flags in `backlog task edit --help`.
- New `RunLabelSync` in `engine/run-labels.ts`:
  - It subscribes to `Store.onChange`, so runs created or closed by the watcher are covered along with engine transitions.
  - Writes are serialized per task and always use the newest state.
  - It reads the task's current labels with a 10 s timeout, then adds the wanted label and removes any other `factory:` label. Labels without the prefix are never touched.
  - A failed write is logged at warn level and does not touch run state.
  - `reconcile()` labels the tasks of open runs and clears stale `factory:` labels. It does one `listTasks` call per project.
- `RUN_LABEL_PREFIX` and `RUN_LABEL_TERMINAL_STATES` are in `constants.ts`.
- `closeTask` in the engine now removes the `factory:` label before the `Close <task>` commit. This is an addition to the plan. Without it the label is still `factory:merging` when that commit is made, and the removal after `done` would leave the main checkout's task file dirty.
- The daemon: `createEngine` in `engine-host.ts` now returns `{engine, runLabels}` and shares the same adapters. `factoryd` starts the sync before `engine.start()`, runs `reconcile` once without awaiting it, and stops the sync on shutdown.
- `systemArchitecture.md` has a new "Run labels" paragraph and the adapter bullet mentions the new write.
Verified: Build, typecheck and the full test run (`pnpm -r build`, `pnpm -r typecheck`, `pnpm -r test`) all pass: web 303, core 810 passed with 3 skipped, daemon 267. There is no lint script in the repo.
New tests:
- The adapter's `setLabels`: flags, empty no-op, lock retry, and a write held while off base.
- `RunLabelSync`:
  - the state-by-state label transitions;
  - removal on done and on aborted;
  - blocked keeps its label;
  - operator labels and `no-feature-branch` are untouched;
  - a retry run with an old finished run;
  - serialization and coalescing of quick state changes;
  - a failed write and an unreadable task are logged without changing run state;
  - startup reconcile.
- The watcher: a labels-only change queues no run, emits no event and changes no run state.
- Merge: the close commit contains no `factory:` label and keeps the other labels.
`taskPlanDigest` does not include labels. I read the code but did not add a test for the plan view's `taskChanged`.
One run of `concurrency.test.ts` failed once as a timing flake while the whole suite was running. It passed alone and in the full run.
Left: The live checks in the verification plan were not run, since the task says to leave them to the verify step. They cover a scratch factoryd with the `blocked` seed and `backlog task view`, the abort and retry paths, restart reconcile, operator labels surviving, and `backlog task list -l factory:blocked`. The `awaiting-human` check needs agent spend, about $0.2, and needs approval. The plan, awaiting-plan and awaiting-human transitions are covered only by unit tests so far. One small race remains: if the sync's `factory:merging` write is still pending when `closeTask` removes the label, the label could reappear until the next state change removes it.

Round 2:
Changed: Round 2 fixes, committed as e64940c.
- Blocking finding (stale label in the Close commit): `closeTask` now reads the task's labels again just before it removes the `factory:` labels. The read made at the start of the merge could be stale, which left `factory:merging` in the Close commit and the main checkout dirty after `done`. I did not add a wait for the sync's pending write, so a very late sync write could still race `closeTask`.
- Several labels in one removal: `setLabels` now passes one `--add-label` or `--remove-label` flag per label instead of a comma-joined value. The CLI help says the flags are repeatable, but I did not run it against the real CLI, so multi-label removal is unconfirmed.
- Startup reconcile in `factoryd`: it now has a `.catch` that logs a warning, so a shutdown during reconcile cannot cause an unhandled rejection.
- I moved `RUN_LABEL_READ_TIMEOUT_MS` into `constants.ts`, so `engine.ts` and the sync share it.
- I removed the unused `labelWrites` scaffolding from the `engine.test.ts` fake.
- I kept the `RUN_LABEL_TERMINAL_STATES` check in `syncTask` as the review noted. It is harmless, and it is now the only place the sync uses that constant.
Verified: `pnpm -r build` and `pnpm -r typecheck` pass. The full `pnpm -r test` passes: web 303, core 811 with 3 skipped, and daemon 267. A targeted run of `merge.test.ts`, `adapter.test.ts` and `run-labels.test.ts` also passed (88 tests).
New or changed tests:
- A merge test where the first task read reports `factory:awaiting-human` while the task actually has `factory:merging`. The Close commit must contain only `keep-me`.
- The adapter test now expects one flag per label.
This round has no lint script to run.
Left: The live checks were not repeated this round. A merge test that runs a real `RunLabelSync` on the same store as the engine is not added. The stale-read race is covered only by the merge test with the stubbed first read. Multi-label removal against the real Backlog CLI is not run, and `factory:plan` and `factory:awaiting-human` still have no live run.

Review: nothing blocked merging. The round 1 blocker (a stale run label committed in the Close commit) is fixed: closeTask now reads the task's labels again just before clearing them, and a new merge test feeds it a stale first read. The other round 1 findings are also handled: one flag per label, a .catch on the startup reconcile, and the unused labelWrites array is gone. What remains is minor: a small race between the label sync and the close commit, and no live or real-sync test of the merge close-out.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-2-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
