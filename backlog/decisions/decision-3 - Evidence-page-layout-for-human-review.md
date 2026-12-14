---
updated_date: '2026-12-14T02:04:53Z'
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
The evidence page is laid out for human review as a scorecard, problems, check-after-merge items, agent decisions, a walkthrough and coverage (user, 2026-12-09). The design is _memory/knowledgeBase/designs/evidence-presentation.md, amended by _memory/knowledgeBase/designs/run-statements.md. This record is dated history. Where it differs from the design, the design is current.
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

