---
updated_date: '2026-12-04T05:02:03Z'
id: decision-1
title: Plan step and plan approval before claim
date: '2026-12-04T04:55:08Z'
status: accepted
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
Today a task in the ready status assigned to @factory goes straight to claim (status In Progress) and implement. The implementer writes its own verification plan and can ask the operator about material decisions, but the operator never approves the approach before code is written. The user wants a plan the operator approves before any implementation starts (2026-12-03). The proof of concept had listed automatic planning as out of scope.
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
Every factory run starts with a plan step. Planning is now in scope.

- Order: queued, worktree, prepare, plan, awaiting plan approval, then (on approve) claim, implement and the rest. The worktree is created before the plan step and reused after approval. The task stays in the ready status until approval; claim (status to active, provenance comment) runs after it.
- The plan step is an agent session. It reads the task, its Implementation Plan field (factory's earlier run sections marked as previous runs) and the repo, and decides whether the existing plan is enough. Either way it produces the plan for this run: the implementation plan, the verification plan, and a structured list of context for the implementer to load (path and reason for each file). When it judges the existing plan sufficient it says so and why, and the run still waits for operator approval (one click).
- The plan is shown to the operator as evidence on the task page and approved from the web app or `factory approve`. Factory checks that every listed context path exists, at approval and again before implement.
- Moving the task to the active status by hand while its plan awaits approval counts as approval (actor backlog), an exception to the rule that a manual status change on an open run counts as abort.
- On approval factory writes the approved plan into the task's Implementation Plan field in its own marked section.
- Implement starts a fresh session (it does not resume the plan session). Its prompt carries the approved plan with the context list first. It no longer writes its own verification plan.
- Revising a plan with operator comments (send back) is part of the send-back work in TASK-31 and TASK-20; until then a plan can be approved or the run aborted.
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
- New run states: plan (resumable after a restart) and awaiting-plan (parked like awaiting-human until the operator acts). Restart, the board and the run summary must tell plan approval apart from merge approval.
- Like any waiting run, a run in awaiting-plan frees the one-at-a-time engine slot, so factory can plan several ready tasks while the operator is away. Each holds a worktree and branch meanwhile. Approved runs resume ahead of queued ones, so a batch of approvals runs before new plans start.
- After approval and claim the run syncs with base before implement, because the worktree was cut at plan time.
- Missing context paths never refuse approval, since a hand move cannot be refused; they are reported on the task and in the implement prompt.
- Every run costs one more agent session, counted against perRunUsd; a models.plan entry is needed.
- checkPlanFile, the Plan file notes line and the end-of-implement plan write are removed.
- Design section 6 item 4 (factory writes the Implementation Plan field only at the end of implement) changes: it writes at plan approval.
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
- Deterministic check of the Implementation Plan field (any operator text outside factory sections skips planning): rejected; the user wants the agent to judge whether a plan is adequate.
- Skip approval when the agent judges the existing plan sufficient: rejected; the approval gate should not depend on agent judgment.
- Plan session in the main checkout with a read-only guard: rejected; agents only run in run worktrees.
- Implement resumes the plan session: rejected in favour of a fresh session driven by the plan's explicit context list.
<!-- SECTION:ALTERNATIVES:END -->

