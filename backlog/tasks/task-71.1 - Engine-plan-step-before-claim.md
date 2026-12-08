---
id: TASK-71.1
title: 'Engine: plan step before claim'
status: Done
assignee:
  - '@factory'
created_date: '2026-12-05T20:45:03Z'
updated_date: '2026-12-06T05:15:09Z'
labels:
  - engine
dependencies: []
references:
  - _memory/knowledgeBase/designs/factory-design.md
parent_task_id: TASK-71
ordinal: 63000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-1 (2026-12-03): every run starts with a plan step so the operator approves the approach before any code is written. Today a triggered run claims the task (status In Progress) and goes straight to implement, and the implementer writes its own verification plan unseen. This task adds the plan step and the waiting state; approving the plan is a separate task. The worktree and prepare move ahead of the plan step because agents only run in run worktrees, and claim moves after approval so the task stays in the ready status while factory plans.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The plan session runs in the run worktree on models.plan (global and project config, default the implement model), counts against perRunUsd and the per-step limits, and can ask the operator a question that the reply resumes
- [x] #2 The plan prompt gives the task, its Implementation Plan field with factory run sections labelled as previous runs, and asks the agent to judge whether the existing plan is enough and to say why
- [x] #3 The plan step returns structured output: implementation plan, verification plan covering every acceptance criterion and DoD item, a context list of {path, why} entries for the implementer to load first, and the verdict on any existing plan with its reason; the output is stored on the step row
- [x] #4 After the step factory checks each context path exists in the worktree and stores the missing ones with the output
- [x] #5 A triggered run goes queued, worktree, prepare, plan, then parks in run state awaiting-plan; claim no longer runs first and the task stays in the ready status
- [x] #6 plan is a resumable run state (rerun after a restart, with the usual step attempt limit); awaiting-plan is a parked state like awaiting-human, which the engine does not pick up on its own
- [x] #7 When the run enters awaiting-plan factory comments on the task with the run id and that a plan waits for approval; a block before claim comments with the run id and executor so the task shows which run it was
- [x] #8 A run waiting for a reply to a question asked during the plan step is distinguishable from one waiting for plan approval in the run summary and the reply logic
- [x] #9 Runs that were already claimed before this build started continue without a plan step
- [x] #10 Test: when the agent judges the existing plan sufficient, the run still parks in awaiting-plan
- [x] #11 Context list paths must be relative to the worktree and stay inside it; an empty list is allowed only when the agent explains why
- [x] #12 Demonstrated end to end on a scratch repo: a triggered task is planned and waits, with the task still in the ready status
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 22 verification plan

### Plan as saved before coding (`verification-plan.md`)

I wrote the plan before editing any file. This is what it said, in brief. It had no results in it.

- **Acceptance criteria 1 to 11**: engine tests with a fake runner and schema, prompt and path unit tests.
  - **AC1**: session cwd, `models.plan` fallback, budgets and limits, a question that a reply resumes.
  - **AC2**: prompt content, with earlier run sections relabelled.
  - **AC3**: structured output stored on the step row.
  - **AC4**: missing paths, including a symlink that points outside the worktree.
  - **AC5**: run order and no claim.
  - **AC6**: resumable `plan` state, the attempt limit, and a parked run that is not picked up.
  - **AC7**: the waiting comment, and the block comment before claim.
  - **AC8**: `replyTarget` and the run summary telling a question from plan approval.
  - **AC9**: no plan step for an already-claimed run.
  - **AC10**: a `sufficient` verdict still parks.
  - **AC11**: schema rejection of bad context paths and an empty list without a reason.
- **AC12**: the `verify-factory` scratch factoryd. If a real agent session was not reachable, fall back to an engine run on a real git repo and real backlog CLI.
- **Definition of done**: review and update the two basicTruths files and the design doc; narrow tests first, then `pnpm -r test` once at the end, plus typecheck.
- **Edge cases**: invalid or empty plan output, interruption and restart before and after parking, a rerun after a reply, a spent budget, no existing plan, retry of a blocked run, and a watcher close of an `awaiting-plan` run.
- **Regressions to re-check**: existing engine tests that assumed claim first, fix and verify questions and replies, restart resume, the web "Needs you" strip, and the `factory restart` waiting list.
- **Evidence**: test logs, typecheck output, and the end-to-end API and database output.

### Changes from the plan

- Existing engine tests now use a helper that starts runs as already claimed (so they skip plan), plus a second helper for runs with the plan done and no claim. I did not plan this up front.
- `engine-host.test.ts` in the daemon also needed changes for the new step order, which the plan did not list.
- `verify-factory` scripts failed to start because the review model equalled the implement model. I changed them to use a separate review model. The plan did not list this.
- I added `awaiting-plan` to the watcher's close-on-done rule and to the web app's needs-human states. The plan did not list these.
- The end-to-end check ran with a real haiku plan session, as the plan hoped. I checked it through the API, SQLite and the `backlog` CLI, not through browser screenshots.

<!-- factory:end run 22 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 9f995c44-74af-4495-b2d2-7163d566fc62:
Changed: Every triggered run now goes worktree, prepare, plan, then parks in the new run state `awaiting-plan`. Claim no longer runs first, so the task stays in its ready status. Nothing moves a parked run on yet, because plan approval is a separate task.

- **Plan step**: `RunEngine.plan` is a read-only session (Read, Grep, Glob) in the run worktree, on `models.plan` (project config, then global, then the implement model).
  - `models.plan` is a new optional field in the config schema.
  - The session counts against `perRunUsd` and the per-step limits, and can ask the operator a question. A reply resumes it. A restart reruns it up to the usual attempt limit.
  - The agent returns the implementation plan, the verification plan, a context list of {path, why}, and its verdict on any existing plan with a reason (`engine/plan.ts`).
  - Context paths must be relative to the worktree and stay inside it. An empty list needs `contextEmptyReason`.
  - Factory stores the output on the step row with `missingContext`: paths that are absent or resolve outside the worktree through a symlink.
  - A session with no valid plan blocks the run.
- **Prompt**: `buildPlanPrompt` gives the task and its Implementation Plan. `labelPreviousRunPlans` in `backlog/plan.ts` relabels factory run sections as "Previous run N".
- **Run states**:
  - `plan` is resumable after a restart. `awaiting-plan` is not, so `nextRun` ignores it.
  - Entering `awaiting-plan` comments `executor: factory / run: <id> / plan: waiting for approval` on the task, even when the agent judged the existing plan sufficient.
  - A run whose claim step is already done skips the plan step.
  - Once something moves a planned run on, the engine finds the plan done and no claim, so it claims and implements.
- **Question vs plan approval**: a question during plan leaves the run `awaiting-human` with `openQuestion: true`. A parked plan is `awaiting-plan` with `openQuestion: false`. `reply` on an `awaiting-plan` run is refused with `not-waiting` and a message naming plan approval.
- **Blocks before claim**: `blockedComment` already carried the executor and run id, so I added a test and no code.
- **Extras beyond the task**:
  - The watcher also closes an `awaiting-plan` run when its task moves to done, as the design says.
  - The web app counts `awaiting-plan` as needing the human.
  - `.claude/skills/verify-factory` scripts wrote a config the daemon rejects, because the review model equalled the implement model. The scratch config now sets a different `VF_REVIEW_MODEL`; I needed that to run the demo.
- **Docs**: I updated `systemArchitecture.md`, `repoStructure.md` and `factory-design.md`. Plan is marked built, and plan approval is still marked planned.
- **Tests**: existing engine tests start from an already-claimed run, so they skip the plan step. The step-order tests and the daemon `engine-host` tests (which now approve the plan by hand) were updated for the new order. I added new plan step tests.
Verified: - **Full test run**: `pnpm -r test` passes: web 224, core 648 passed (3 skipped), daemon 200. Saved in `full-test.log`.
  - It first failed 4 `engine-host` tests in the daemon, which I fixed and then reran the whole suite.
  - Narrow runs of core engine, config, watcher, daemon approve-routes and web lib also pass. `pnpm -r typecheck` is clean.
- **Acceptance criteria 1 to 11** are covered by engine and unit tests with a fake session runner:
  - **Session setup**: cwd is the worktree, the model comes from `models.plan` with the implement fallback, limits are passed, and cost counts toward the budget. A spent budget blocks before the plan session starts.
  - **Plan prompt and output**: the previous-run labelling and the existing-plan verdict request, the stored output, and the missing-path checks (absent and symlink-out).
  - **Run order and parking**: step order, parking in `awaiting-plan`, no claim and no status write, and the engine ignoring a parked run.
  - **Comments**: the waiting comment, and a block before claim carrying executor and run id.
  - **Restarts and resume**: restart after a plan interruption, the attempt limit, and re-parking a run left in `plan` without a second session.
  - **Questions and replies**: a question during plan, the reply that resumes it, and the refused reply on `awaiting-plan`.
  - **Existing-plan verdicts**: a `sufficient` verdict still parks.
  - **Already-claimed runs**: they run no plan step.
  - **Context paths and approved runs**: schema rejection of bad context paths, and the post-approval claim then implement.
- **Acceptance criterion 12 (end to end)**: I ran a scratch factoryd on a scratch repo with a real haiku plan session, via `verify-factory`.
  - The task stayed "Up Next" (the ready status). The run showed `awaiting-plan`, `openQuestion: false` and only the steps worktree, prepare and plan. There was no claim step.
  - The task had one comment, "executor: factory / run: 1 / plan: waiting for approval". The plan output was stored with `missingContext` empty and the verdict `none`.
  - The scratch daemon is stopped and removed. Only the API, SQLite and `backlog` output were captured; no web app screenshot was taken.
- **Definition of done 1 to 3**: both `_memory/basicTruths` files and the design doc are updated. The full suite summary is in the Evidence field. You asked for it in the task notes, but Factory owns the notes, so I did not write there.
Left: - Plan approval is a separate task, so nothing moves an `awaiting-plan` run on yet. Until it exists, moving the run on by hand is the only way (the tests set the state to `claimed`).
- The web app only treats `awaiting-plan` as "needs you". It does not show the plan or label it as plan approval.
- The plan session's tools are read-only (Read, Grep, Glob). That was my choice; the task did not specify it.
- The Evidence field repeats the full-suite summary line for you to paste into the task notes.
Evidence: verification-plan.md: the plan saved before any edit
typecheck.log: `pnpm -r typecheck` output, clean for web, core and daemon
narrow-core-tests.log: core engine, config and watcher tests, 448 passed
narrow-daemon-tests.log: daemon approve-routes test, 18 passed
narrow-web-tests.log: web lib tests, 82 passed
full-test.log: final `pnpm -r test`: web 224 passed; core 648 passed, 3 skipped; daemon 200 passed
e2e/runs-after-plan.json: GET /api/runs from the scratch factoryd, run in `awaiting-plan` with `openQuestion` false
e2e/GET-api-runs.api.json: the saved response of the same API call
e2e/run-detail.json: run detail for run 1; its steps are worktree, prepare and plan
e2e/task-after-plan.txt: `backlog task view` of the scratch task, still "Up Next", with the "plan: waiting for approval" comment
e2e/plan-step-output.txt: the stored plan step output (plan, verification plan, context, verdict, missingContext)
e2e/steps.txt: the step rows of the scratch run: worktree, prepare, plan, all done
e2e/GET-api-runs-1.api.json, e2e/project-setup.log, e2e/launch-failure-logs: saved by the launch and drive scripts; the launch-failure-logs come from my first, failed launch
Plan file: saved before the first commit

Review of run 22 by opus: nothing blocks merging
I found no blocking problems in TASK-71.1. Acceptance criteria 1 to 11 are met in code and tests, AC12 is met on the implementer's saved scratch-repo evidence, and the diff breaks no CLAUDE.md rule. Until plan approval is built, a run parked in awaiting-plan can't be aborted or retried, and only moving its task to done closes it, so someone should decide on that before deploying. A few comments and one line in systemArchitecture.md are out of date.

Evidence for run 22: 16 pass, 3 fail
Failing: DoD 1, DoD 2, check 4
Run page: http://127.0.0.1:4747/p/factory/t/TASK-71.1?run=22

Merged by hand into the task-71 feature branch (merge 6c15cbe), not main, at the user request (2026-12-05), so the running factoryd keeps the old flow until plan approval (TASK-71.2) exists. The merged tree is identical to the verified run branch factory/TASK-71.1-r1, whose verify step reran pnpm -r test (exit 0). DoD 1 and 2 were marked fail in the evidence only because the verifier cited no artifact file (TASK-63); the run branch diff changes systemArchitecture.md, repoStructure.md and factory-design.md.

2026-12-05: the task-71 branch was renamed to feature/TASK-71 to match the feature branch naming in decision-2 (TASK-72).
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-05T21:13:58Z

---

executor: factory 6ad8eb8-dirty
run: 22
starting: worktree

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Every factory run now plans before it claims: queued, worktree, prepare, plan, then the run parks in awaiting-plan with the task still in the ready status and a task comment saying a plan waits. The plan step runs in the run worktree on models.plan (default the implement model), judges any existing Implementation Plan and returns the implementation plan, verification plan, a {path, why} context list (paths checked to exist and stay inside the worktree) and its verdict, stored on the step row. plan is resumable after a restart; awaiting-plan is parked. Runs already claimed before this build skip the plan step. Verified by review (no blocking findings), the full test suite rerun by verify, and a scratch-repo end-to-end run. Merged into the task-71 feature branch only. Open risk from review: until TASK-71.2 adds approval and abort, a run in awaiting-plan can only be closed by moving its task to Done, so this branch must not be deployed to the running factoryd on its own.
<!-- SECTION:FINAL_SUMMARY:END -->
