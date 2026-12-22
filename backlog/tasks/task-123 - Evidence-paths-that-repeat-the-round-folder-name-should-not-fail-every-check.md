---
id: TASK-123
title: Evidence paths that repeat the round folder name should not fail every check
status: To Do
assignee: []
created_date: '2026-12-14T05:58:40Z'
updated_date: '2026-12-14T18:53:53Z'
labels: []
dependencies: []
references:
  - packages/core/src/engine/evidence.ts
  - packages/core/src/engine/verify-report.ts
  - packages/core/src/engine/prompt.ts
type: bug
ordinal: 132000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
From round 2 on, a run's evidence folder is `<run>/evidence/round-N/`, and `checkArtifact` resolves every cited path relative to it. In drama-studio run 77 (TASK-20.2), round 3 verify ran its shell from the parent `evidence/` folder and cited every artifact as `round-3/exp-run/...`. Factory looked for `evidence/round-3/round-3/...`, dropped every artifact as "the file does not exist", and scored the round 0 pass / 19 fail although the files were present (round 2, which cited plain paths, scored 16 / 1). The fix agent made the same mistake through `save_check`: naming its log `round-3/pytest-full-suite-after-merge.log` created `evidence/round-3/round-3/`, and `evidence/round-2/round-2/` exists the same way. TASK-110 will point verify at earlier round folders, which makes this mix-up more likely. Chosen fix (Josh, 2026-12-13): tolerate the prefix when judging citations, and also reject it at the point where agents write and report paths.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 A verify report citation or walkthrough frame that starts with the current round's folder name (such as `round-3/` in round 3) is judged as the same path without that prefix, and the stored artifact path matches what a plain citation would store
- [ ] #2 The prefix is stripped only for the current round's folder; a citation of another round's folder (such as `round-2/` in round 3) is judged as before
- [ ] #3 `save_check` refuses a log name that starts with `round-<n>/` and returns an error message telling the agent that names are relative to the round's evidence folder
- [ ] #4 The verify report schema rejects artifact, transcript and frame paths that start with `round-<n>/`, so the agent gets a validation error it can correct before the report is accepted
- [ ] #5 From round 2 on, the verify and fix prompts state that cited and saved paths are relative to the round's own evidence folder and give an example path without a round prefix
- [ ] #6 Tests cover a round 1 citation, a round 3 citation with and without the `round-3/` prefix, a `round-2/` citation in round 3, the `save_check` refusal and the schema rejection
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->
