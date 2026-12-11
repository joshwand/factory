---
id: TASK-110
title: >-
  Verify should be told where the previous round's verification method and
  artifacts are
status: To Do
assignee: []
created_date: '2026-12-11T04:47:07Z'
labels: []
dependencies: []
ordinal: 100000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Each verify round starts fresh. In run 71, round 3 verify drove a scratch factoryd through plan approval to Ready for review and captured screenshots; round 4 knew nothing of this and fell back to rendering a fixture, and the round 4 review did not notice the drop. Putting the whole previous write-up into the prompt would waste context, so verify should only be pointed at it on disk.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 From round 2 onward, the verify prompt names the files on disk that hold the previous verify round's write-up and artifacts (for example the earlier round's evidence folder), without including their content
- [ ] #2 The prompt asks verify to reuse the earlier round's method for requirements a user can observe, or say in the write-up why it changed method
- [ ] #3 Tests cover the prompt for round 1 (no pointer) and a later round (pointer present)
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
