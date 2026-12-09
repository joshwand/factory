---
id: TASK-63
title: >-
  Doc-only criteria fail the evidence check when the verifier cites no artifact
  file
status: To Do
assignee: []
created_date: '2026-12-03T06:25:56Z'
updated_date: '2026-12-09T14:38:41Z'
labels:
  - engine
  - evidence
dependencies: []
references:
  - packages/core/src/engine/evidence.ts
  - _memory/knowledgeBase/designs/factory-design.md
ordinal: 54000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-61 run 15 showed "16 pass, 2 fail" on the review page, but both fails were Definition of Done items 1 and 2 (update _memory/basicTruths/repoStructure.md and reconcile factory-design.md). The verifier reported them as pass and pointed to the diff, which did contain both updates, but it listed no artifact files. `judge()` in packages/core/src/engine/evidence.ts turns any pass with no valid artifact into a fail (design section 8, "turns a pass with no valid artifact into a fail"), so the review page showed two false failures and the user had to dig through the database to find out they were fine. The rule is deliberate and stops unsupported passes, but for items whose only proof is a change in the diff (doc updates, memory files), the verify agent either needs to save something it can cite, or the review needs to show a missing artifact differently from a real failure. Pick the approach after reading the verify prompt, evidence.ts and the review page; ask the user if it changes the design rule.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A verify run where a criterion is met only by files changed in the diff (for example a memory doc update) ends with that criterion shown as passed with cited evidence, or shown in a state the review page clearly labels as missing evidence rather than failed
- [ ] #2 A pass that cites no evidence for a criterion that is not met by the diff is still not counted as a pass
- [ ] #3 Tests in packages/core cover both cases above
- [ ] #4 factory-design.md section 8 describes the rule as built
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Superseded by TASK-82.3 (decision-3): a cited diff hunk counts as proof for docs, config and code-structure requirements, and an uncited pass the diff does not support stays a fail. Archived 2026-12-09.
<!-- SECTION:NOTES:END -->
