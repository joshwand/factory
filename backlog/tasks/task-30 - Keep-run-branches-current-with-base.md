---
id: TASK-30
title: Keep run branches current with base
status: To Do
assignee: []
created_date: '2026-11-28T06:41:37Z'
labels:
  - m2
  - git
  - engine
dependencies:
  - TASK-13
  - TASK-6
references:
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 30000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Verification and review run on the branch as it was; if base moved in the meantime, the merged result is unverified, and a conflict needs the agent to see conflict markers in its worktree (design section 6).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Before verify, the run branch is updated from base in the worktree
- [ ] #2 At Approve, if base moved since the last verify, the branch is updated and verify and review rerun before merging
- [ ] #3 A conflict starts a fix step in the worktree with the conflicted files listed; afterwards the run goes through verify and review and back to the human
- [ ] #4 Tests against temporary repos cover a clean update, a moved base at approve and a conflict
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
