---
updated_date: '2026-12-14T02:04:53Z'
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
Every factory run starts with a plan step, and the operator approves the plan before implementation starts (user, 2026-12-03). The design is section 6 of _memory/knowledgeBase/designs/factory-design.md. This record is dated history. Where it differs from the design, the design is current.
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

