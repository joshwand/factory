---
id: TASK-128
title: >-
  Plan approval should surface spec gaps and design decisions before
  implementation
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-19T07:11:58Z'
updated_date: '2026-12-23T05:22:14Z'
labels: []
dependencies:
  - TASK-122.7
  - TASK-122
references:
  - packages/core/src/engine/plan.ts
  - packages/web/src/components/PlanReview.tsx
  - TASK-131
documentation:
  - _memory/knowledgeBase/designs/run-statements.md
ordinal: 137000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The operator skips long plans because file-by-file edits make it hard to spot what needs judgment. Use Plan to check whether the task describes the right outcome clearly enough to start. Investigate the repo as deeply as needed. Keep the reading burden proportional to uncertainty.

The investigation has a goal: a question that Implement would otherwise put to the operator mid-run, and that reading the code could have raised, should reach the operator in Spec Review. Before writing the spec, Plan should trace the code the change touches: each way a user or caller reaches the behavior (web, CLI, API, manual task moves), the callers and stored data the change affects, the tests that pin current behavior, and preconditions such as dependencies that are not merged into the run's base. Plan judges how deep to go for each task, with that list as the minimum. Where the code settles a question, Plan answers it and does not show it to the operator. Where the code leaves it open, Plan raises a decision or an assumption. Plan stays read-only in this task; letting it run commands to settle a question is separate later work, likely behind a factory.yml setting.

For a clear bug fix the whole review might read “Spec is sufficient. No open decisions, assumptions or criteria changes. We will reproduce the failure and check that valid inputs still work.”

For “cancel a run”, surface whether cancellation preserves uncommitted work, explain the consequences of preserving or discarding it, and recommend an option. Leave how to stop a process to Implement unless it affects the agreed behavior.

Keep Plan as the internal step and use the existing approval and send-back flow. Preserve the scenario work in TASK-122.6.

Spec Review and Evidence should show the same run Statements at different times. A reviewer should be able to follow a requirement back to the operator decision that established it. Keep the short spec summary, technical handoff and context list outside Statements. Reuse TASK-122 without duplicating its scenario or requirement records.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The task page calls the pre-implementation review Spec Review and the approval action Approve specification. The operator can review and act without opening technical details.
- [ ] #2 For a complete task, confirm sufficiency, explicitly indicate when there are no open decisions, and omit repeated requirements and empty sections. Approval remains manual.
- [ ] #3 For incomplete tasks, propose observable behavior, scope limits and relevant edge cases. Distinguish proposals from settled requirements and flag contradictions.
- [ ] #4 Show unresolved ambiguities and consequential design decisions first, with viable options, consequences and a recommendation where possible. Never present a recommendation as an operator decision.
- [ ] #5 Separate correctable assumptions from questions requiring an answer. Keep routine implementation choices and lists of code edits out of the default view.
- [ ] #6 Keep proposed acceptance criterion additions, amendments, removals, rejected edits and task change warnings visible. Summarize verification in terms of observable outcomes.
- [ ] #7 Technical approach, detailed verification, context files and the prior plan assessment are available on demand, collapsed by default.
- [ ] #8 After Send back, the revised spec and proposed criteria reflect the answers, retire resolved questions and retain unanswered ones. Earlier versions remain accessible.
- [ ] #9 Implement receives approved behavior and decisions. Downstream agents retain detailed verification and context. Existing saved plans remain readable.
- [ ] #10 Spec Review reads run Statements by stable ID. Gaps and contradictions are problems, decisions and assumptions are distinguishable choices, operator answers are linked verdicts, and optional context can be a note.
- [ ] #11 Every required decision needs an explicit operator answer. While any remain open, web, CLI, API and manual task moves cannot start implementation. Explain what remains unanswered. Approval accepts remaining assumptions together and records those verdicts.
- [ ] #12 Revisions preserve operator answers and links, show outstanding items once and keep superseded proposals in history. A changed decision cannot inherit consent to a different proposal.
- [ ] #13 Proposed requirements do not count toward coverage or bind Implement. Only Factory creates authoritative shoulds from approved requirements and scenarios, linked to their proposals and relevant operator verdicts. Rejected or superseded proposals produce no active should.
- [ ] #14 Demonstrate a run from a proposed choice through an operator answer, revised spec, approval and verification. From Evidence, follow the verdict to the should and back to the original proposal and answer by ID.
- [ ] #15 Statements inspector (TASK-122.16) — Link Spec Review items to planning statements and operator verdicts. Trace a revised proposal to the approved should, the statements supplied to Implement and the resulting Evidence verdict. Preserve earlier versions and distinguish rejected proposals. If the inspector is pending, expose and test the underlying data here. TASK-122.16 then owns the UI check.
- [ ] #16 Before writing the spec, Plan traces the code the change touches: each entry point to the behavior, the callers and stored data it affects, the tests that pin current behavior, and preconditions such as unmerged dependencies. A question the code settles does not appear as an open item; a question the code leaves open appears as a decision or an assumption.
- [ ] #17 The plan result has a required list of what Plan checked in the repo and what each check settled or left open. Spec Review shows it under technical details, collapsed by default, and a result without it is rejected as incomplete.
- [ ] #18 The live demonstration uses a task with an ambiguity that only reading the code reveals (for example a behavior reachable from two entry points that the task names once). Spec Review surfaces it, and Implement finishes without asking the operator about it.
- [ ] #19 Each open decision in Spec Review has a control to pick one of its options or write another answer, with no option preselected; the web page, the API and the factory CLI each store the answer as an operator verdict linked to that decision by id. Controls for assumptions, proposed criterion changes and corrections are TASK-144
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-20T01:22:30Z

---

executor: factory
run: 102
question: TASK-128 needs the Statements work from TASK-122, and this worktree does not have it. TASK-122.1, .2, .3 and .8 are Done, but they merged into `feature/TASK-122`, not `main`. The parent TASK-122 is still To Do. This worktree has no `statements` table, no `engine/statements.ts` and no migration 11. TASK-122.7 (replaces and withdrawal) and TASK-122.6 (plan returns scenarios as a list) are not built anywhere. Criteria 10 to 15 (stable IDs, linked operator verdicts, revisions that keep answers, should creation from approved requirements, the Evidence trace) all build on that code.

How should I plan this? Pick one:

A. Plan against `feature/TASK-122` as the base. The plan assumes tables and helpers from .1, .2, .3 and .8 exist. TASK-128 builds the missing parts it needs (replaces and withdrawal from .7, plus the Spec Review layer). Needs the run to start from that branch.

B. Split TASK-128 into two. Part 1 is the Spec Review UI and flow on today's `main`: renamed headings, approve gating on open decisions, collapsed technical details, send-back that keeps answers, and an expanded plan output schema with problems, decisions, assumptions and questions. Criteria 1 to 9 and 11. Part 2 covers criteria 10 and 12 to 15 and waits until TASK-122 merges to `main`.

C. Build a minimal stand-in for plan items with their own IDs inside the plan step output, with no statements table. Later migrate it to Statements. This risks duplicating the TASK-122 records, which the description says to avoid.

My recommendation is B if you want to start now, or A if the run can be based on `feature/TASK-122`. Which do you want, and should I mark the criteria that depend on the missing code as deferred?

---

author: factory
created: 2026-12-20T01:24:41Z

---

executor: factory
run: 102
aborted by: web
session stopped in state: awaiting-human

---
<!-- COMMENTS:END -->
