---
id: TASK-47
title: >-
  questions: answered questions shouldn't be on top and in admonition anymore
  they
status: Pending Review
assignee:
  - '@factory'
created_date: '2026-12-01T22:11:00Z'
updated_date: '2026-12-01T22:18:46Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
belongs closer to 'steps' since its part of the overall history. ux tbd.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 55385cd5-ce65-42e8-9861-7d8826cad281:
Changed: On the task page, answered and no-longer-open questions no longer sit at the top in the admonition. Only questions still waiting for a reply stay in the attention box, along with the reply form and the terminal fallback command. Closed questions (answered, or never answered) now appear in a plain "Questions" section after "Steps" (new `QuestionHistory` component). After a reply is accepted, the "Reply sent." status stays visible and gets focus even once no question is open. Edits are in `packages/web/src/components/TaskParts.tsx` and `TaskPage.tsx`, plus tests. Committed as b274b5a.
Verified: `tsc --noEmit` is clean for packages/web, and the web vitest suite passes (159 of 159). I updated the existing QuestionList tests and added tests for `QuestionHistory`. I did not run the app or look at the page in a browser, and eslint would not run because the repo has no config in the new format.
Left: The exact look of the new Questions section is untested, and the task said the UX was still to be decided. The `.admonition-info` CSS rules are now unused; I left them in place.
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-01T22:17:20Z

---

executor: factory dc1364f
run: 5
starting: worktree

---
<!-- COMMENTS:END -->
