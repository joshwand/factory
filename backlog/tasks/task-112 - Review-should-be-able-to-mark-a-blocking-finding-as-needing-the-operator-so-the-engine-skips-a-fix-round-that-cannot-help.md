---
id: TASK-112
title: >-
  Review should be able to mark a blocking finding as needing the operator, so
  the engine skips a fix round that cannot help
status: To Do
assignee: []
created_date: '2026-12-11T04:54:32Z'
labels: []
dependencies: []
ordinal: 102000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
In run 71 (TASK-82 feature merge), the round 3 review blocked only on acceptance criterion 2 (record the operator's review of the first new-format run in evidence-presentation.md). Only the operator can meet that, and only after the run, and the review said so in its text. It still set blocking: true, and the engine started an automatic fix round that could not address the criterion. The fix agent added a minor test instead, and round 4 (fix, verify, review) cost about $1.21 without changing whether the run could merge.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The review report can mark a blocking finding as needing the operator, separately from findings a fix step can address
- [ ] #2 When every blocking finding needs the operator, the engine does not start an automatic fix round; the run goes to awaiting-human with those findings shown first on the evidence page
- [ ] #3 When a review has both kinds of blocking findings, the engine still starts a fix round for the fixable ones
- [ ] #4 The review prompt explains when to use each kind, with a criterion that can only be met after merge as the example of needing the operator
- [ ] #5 Tests cover all three cases: operator-only, fixable-only and mixed
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
