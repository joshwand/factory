---
updated_date: '2026-12-09T05:10:50Z'
id: decision-3
title: Evidence page layout for human review
date: '2026-12-09T04:49:24Z'
status: accepted
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
The evidence page (evidence.md, rendered on the task page) is about 15 KB for a typical run. The decision-relevant facts are scattered and repeated by the verify agent and the reviewer, items that need the operator come last, doc-only criteria fail for citing no file (TASK-63), and test-pass logs stand in for observing the user flows. Run 37 (vsagent TASK-172) was the worked example.
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
- The page follows _memory/knowledgeBase/designs/evidence-presentation.md: a scorecard (correctness, completeness, verification, compliance, count of agent decisions) with red/yellow/green dots; problems grouped as wrong or missing, incomplete, unobserved or weakly checked, each as expected/actual/comments/proposed fix; a check-after-merge list; decisions the agent made, for the operator to overrule; a walkthrough of user scenarios; a coverage table; narrative and costs collapsed.
- Severity dots are the one place emoji are used.
- The verification plan lists the user scenarios and names the expected proof method per requirement; the operator approves both with the plan. A result shown by the planned method or a stronger one is green.
- A requirement that can only be checked after merge is a yellow unobserved problem and a check-after-merge line, which becomes a follow-up task on Approve (user, 2026-12-09).
- How each scenario is captured (screenshot, recording, terminal) belongs to the repo's verification guidance.
- A repo that gives verify no documented way to drive the real app (a verification skill, or instructions in CLAUDE.md or AGENTS.md) cannot produce a walkthrough, so verify blocks the run (user, 2026-12-09).
- The page is read-only for now; per-item replies come later, batched like a pull request review.
- Design assumption: the operator approves 90% or more of runs as-is; an auto-merge score with a user threshold comes later. The first run produced in this format tests the happy path.
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
- Verify and review report problems, agent decisions, per-requirement method and proof excerpts in structured form; factory merges them and computes the scorecard.
- A diff hunk becomes valid proof for docs, config or code-structure requirements (resolves TASK-63).
- Factory runs rerun failures on the base commit and reports old or new.
- vsagent and other projects need a verification skill before factory can verify their runs.
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
- Keep one results table per criterion with prose write-ups: the current page; too slow to scan.
- Problems and decisions as tables: rejected by the user, long cells unreadable.
- Group problems by whether a decision is needed: rejected; grouping is by severity of fault.
- Separate "how the implementer read the spec" notes: dropped; folded into agent decisions.
<!-- SECTION:ALTERNATIVES:END -->

