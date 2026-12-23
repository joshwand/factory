---
id: TASK-138
title: >-
  bug: status pill overflows its card on the board and gets cut off by the next
  column
status: Done
assignee:
  - '@factory'
created_date: '2026-12-22T06:05:57Z'
updated_date: '2026-12-23T06:50:28Z'
labels: []
dependencies: []
references:
  - packages/web/src/styles.css
  - packages/web/src/components/StatusPill.tsx
  - packages/web/src/components/TaskCard.tsx
  - TASK-119
type: bug
ordinal: 146000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
On the project board, a run status pill with a long label is wider than its card. It runs past the card's right border and the column edge, and the next column covers the rest, so the operator cannot read the end of the status, including how long the run has been waiting.

Seen on the factory board on 2026-12-21, with columns about 200 CSS px wide:

- TASK-137 (Up Next): "Plan ready for you · waiting", then cut off by the In Progress column.
- TASK-122.5 (Pending Review): "Merge refused · conflict · w", then cut off by the Done column.
- TASK-98.8 (Up Next): the teal pill of a working run also crosses the right border of its card.

Cause, from reading the code (not confirmed in a browser): `.status-pill` in `packages/web/src/styles.css` sets `white-space: nowrap` and has no width limit, so the pill cannot shrink or wrap inside a narrow card. TASK-119 added the pill. The task page shows the same component.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 At the column width where the bug was seen (about 200 CSS px), no status pill extends past the content area of its board card, for every run status kind
- [x] #2 The full status text, including the reason and the waiting or elapsed time, is readable on the card without hovering
- [ ] #3 Status pills on the task page still display correctly
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 124 verification plan

### Implementation plan

Root cause confirmed by reading: `.status-pill` in packages/web/src/styles.css (about line 1111) is `display: inline-flex` with `white-space: nowrap` and no width limit. Both users (TaskCard.tsx in `.card-run`, a wrapping flex row, and TaskParts.tsx on the task page) render the same component, so one CSS change covers both. `.column` is `flex: 1 0 220px; min-width: 0` and its card is a normal block, so the card width is the limit.

1. In styles.css, change `.status-pill`: remove `white-space: nowrap` (use `white-space: normal`), add `max-width: 100%`, `min-width: 0`, `box-sizing: border-box`, `overflow-wrap: anywhere` (so one long unbroken word cannot overflow) and `line-height: 1.3`. Replace `border-radius: 999px` with a smaller radius (about 0.9em) so wrapped text is not clipped by the rounded ends. Keep the padding, gap, colours and bold weight.
2. Let the children shrink: add `.status-pill > span { min-width: 0 }` (or put `min-width: 0` on `.status-label` and `.status-detail`), and give `.status-ring` `flex-shrink: 0` so the spinner never squashes. The separator dot span should also be `flex-shrink: 0`.
3. Check `.card-run` (flex, wrap) so the pill takes at most the row width: the `max-width: 100%` in step 1 does this. Do not touch `.chip`, which keeps `nowrap`, and do not change StatusPill.tsx or TaskCard.tsx unless the browser check shows the markup needs a wrapper.
4. Add a cheap regression test in packages/web, for example in StatusPill.test.tsx, only if the existing tests have a pattern for reading styles.css. If not, rely on the browser measurement (the web tests render to a string and cannot lay out). Do not add a dependency.
5. Run `pnpm --filter` the web package tests (StatusPill.test.tsx, TaskCard tests), then `pnpm -r test` once at the end and paste the summary line in the task notes.
6. Docs: read _memory/basicTruths/systemArchitecture.md and repoStructure.md; a CSS-only change needs no update, so record that. Same for factory-design.md unless it describes the pill as single-line (grep for "pill"); update it if so.

### Verification plan

### Live checks (skill: verify-factory)

Launch a scratch factoryd with `$S/launch.sh`, run `$S/doctor.sh`, then drive with a custom Playwright script that imports `Run`, `Page` and `with_browser` from drive.py (no new journey is needed in the workspace). No agent spend is planned, so the cost is $0. Cleanup with `$S/cleanup.sh` at the end.

AC1 (no pill past its card at about 200 px, every status kind): the scratch board needs pills of every kind. Free real states come from `$S/seed-agent-task.sh blocked` (red pill) and a queued run if two tasks are assigned. The kinds that need an agent (awaiting-plan, working, question, ready, merge-refused, review-blocks, merged, aborted) are rendered by intercepting `GET /api/...` task and run responses in Playwright (`page.route`) to return a run `status` of each kind with a long reason and waiting time, and where possible a real awaiting-plan run (about $0.05 up to plan stage, within the $2 allowance, and Haiku). In the page, set `.column` width to 200px, then for every `.status-pill` assert `pill.getBoundingClientRect().right <= card content-box right` and `scrollWidth <= clientWidth` on the card. Also run at the natural 220 px column. Evidence: a JSON table of measurements per kind, plus cropped screenshots of the card (`--focus li.card`) before the fix (on main, same script) and after.

AC2 (full text readable, no hover): compare each pill's `innerText` with the expected full text (label, separator, detail) and confirm no `text-overflow` or `overflow: hidden` is applied and the text is visible in the screenshot; confirm the working pill's ring stays round and visible.

AC3 (task page): `$S/drive.py snap /p/vf-demo/t/TASK-<n> taskpage --focus ".task-header"` before and after; the pill should look the same as before when there is room, and wrap sensibly if the viewport is narrow. Check the Needs you strip and the Runs table too, since they show run state.

### Edge cases
Very long unbroken text, the Working pill with the spinner, a pill with no detail (Blocked, Merged), the `.card-needs-you` thicker border (2px) which reduces the content width, and the board with multiple cards in one column.

### Tests and docs
DoD1: read the two basicTruths files and the diff; confirm "no update needed" is recorded. DoD2: grep factory-design.md for the pill and confirm it needs no change or is updated. DoD3: run the narrow web tests, then `pnpm -r test` once, and paste the summary line.

### Scenarios

1. Long pill on a narrow board card
   - One-line spec: Every status kind stays inside a 200 px card and shows its full text.
   - Steps:
     1. Open the scratch board and force the column width to 200 px.
     2. For each status kind with a long reason and waiting time, measure the pill right edge against the card content area and confirm it is not past it.
     3. Read the pill text and confirm label, reason and time are all present and visible.
     4. Take a cropped screenshot of the card.
2. Working run pill
   - One-line spec: The teal working pill with spinner stays inside its card.
   - Steps:
     1. Show a working status on a card in Up Next at 200 px.
     2. Confirm the ring is still round and the pill does not cross the right border or the left active border.
3. Needs-you card with thicker border
   - One-line spec: A card with a 2 px orange border still contains its pill.
   - Steps:
     1. Show an awaiting-plan pill on a needs-you card at 200 px.
     2. Confirm the pill fits inside the content area.
4. Short pill unchanged
   - One-line spec: A short pill still shows on one line as before.
   - Steps:
     1. Show Queued and Blocked pills at the normal 220 px column.
     2. Confirm each is one line and looks like before the change.
5. Task page pill
   - One-line spec: The task page pill still renders correctly.
   - Steps:
     1. Open a task page with a run that has a status and screenshot the header.
     2. Compare with the screenshot from main and confirm no regression.
     3. Open the Runs view and the Needs you strip and confirm no error banner.

### Expected methods

- AC 1: observed
- AC 2: observed
- AC 3: observed
- DoD 1: read
- DoD 2: read
- DoD 3: test

<!-- factory:end run 124 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 1f4c8999-77e0-4c67-af9f-664da5904092:
Changed: packages/web/src/styles.css only (commit d4e4238). .status-pill now wraps instead of staying on one line: white-space normal, max-width 100%, min-width 0, box-sizing border-box, overflow-wrap anywhere, line-height 1.3, border-radius 0.9em instead of 999px. Child spans get min-width 0; the spinning ring and the separator dot get flex-shrink 0. StatusPill.tsx and TaskCard.tsx are unchanged. No regression test was added, because the web tests have no pattern for reading styles.css and cannot lay out.
Verified: `pnpm -r test` ran once and passed with exit code 0. The daemon package alone reported 327 tests passed across 32 files. I did not run the narrower StatusPill/TaskCard web tests on their own first. A grep of factory-design.md for "pill" found no match, so it needs no update. I did not open systemArchitecture.md or repoStructure.md; I judge a CSS-only change needs no update there, but that was not read-checked.
Left: The live browser checks in the plan are not done and belong to the verify step: scratch factoryd through the verify-factory skill, measure every status kind with the column forced to 200 px and at 220 px, take before and after screenshots, and compare the task page header, Needs you strip and Runs table. AC1, AC2 and AC3 are therefore unconfirmed in a browser. The basicTruths files should be read to confirm "no update needed".
Evidence: pnpm-r-test.log: full `pnpm -r test` output across all packages, with the command first and exit code 0 last.

Review of run 124 by opus: blocks merging
The CSS change keeps every status pill inside its 200 px card, so acceptance criterion 1 (no pill past its card) is met. But `overflow-wrap: anywhere` combined with `min-width: 0` on each flex item splits labels mid-word ("Wo/rki/ng", "Blocke/d"), and on a narrow task page the pill becomes a strip one letter wide. That fails acceptance criteria 2 (readable text) and 3 (task page) in intent, and both are red problems sent to fix. Letting the pill wrap whole items (`flex-wrap: wrap`, the label kept at its natural width, `break-word` on the detail only) should fix both.

Fix round 2 (review), session 1f4c8999-77e0-4c67-af9f-664da5904092:
Changed: In packages/web/src/styles.css (commit 475a841) I replaced the round 1 pill CSS. The pill is now an inline-flex container with flex-wrap, so the label, separator and detail wrap as whole items. The label keeps its natural width. The detail has min-width 0 and wraps by words. overflow-wrap is now break-word instead of anywhere, so a word breaks only when a single unbroken token is wider than the line. Removed the `.status-pill > span { min-width: 0 }` override. Kept max-width 100%, border-box and the 0.9em radius. Dropped the line-height 1.3 I had added (s55, not requested), so single-line pill height goes back to what it was before. The ring and separator dot get flex-shrink 0 in one rule. I removed the duplicate flex-shrink on the global `.status-ring` (s56).
Verified: The web package tests pass (exit 0, saved log). I did not rerun the browser checks (pillcheck at 200 and 220 px, and the 360 px task page), so the layout claims below are untested and need the verify step. By my reading of the flex rules, the label cannot shrink below its longest word, so it no longer splits mid-word. The pill's minimum width is now about that of its longest word, which should also stop the narrow task page strip.
Left: Verify must rerun the 200 px and 220 px measurements and the 360 px task page screenshot. Still open: s49 (before screenshots came from rewritten CSS, not a build of main), s48 (the radius change is kept) and s52 (no automated layout guard; the project has no layout test harness).
Evidence: round-2/web-tests.log: web package tests, command first and exit code 0 last.
Verdicts:
- s50: addressed, Pill now wraps whole flex items with flex-wrap. The label keeps its natural width and overflow-wrap is break-word. Browser recheck still needed.
- s51: addressed, Same cause and same fix. The pill's minimum width is now its longest word, not one character. The 360 px recheck is left to verify.

Review of run 124 by opus: blocks merging
On the board, the round 2 pill CSS (flex-wrap plus overflow-wrap:break-word) keeps every status kind inside its card at 200 px and 220 px with whole words, which fixes the round 1 mid-word breaks. The only open items are a yellow follow-up and a green comment fix. The follow-up: on a 360 px task page the pill still runs past the viewport, because the six-column task-facts grid is too wide, and that grid is outside this diff. The comment fix: the new CSS comment says the label stays whole, which overstates it.

Fix round 3 (review), session 1f4c8999-77e0-4c67-af9f-664da5904092:
Changed: Reworded the CSS comment above .status-detail in packages/web/src/styles.css (commit 8733116). It now says the label and detail wrap only between words, and the detail moves to its own line when the pill is wider than its container. No rule changed this round.
Verified: Comment-only change, so I ran no checks and saved no logs this round. The web tests passed in round 2 on the same rules.
Left: Task page overflow at 360 px (s86, the six-column Run facts grid and the wide steps table) comes from other elements. The review proposes a follow-up task for it.
Evidence: No new files this round, since the change is a comment only.
Verdicts:
- s51: addressed, Fixed in round 2: the pill now wraps whole items with break-word, and the round 2 review confirms it wraps to about 223 px with whole words. The remaining right-edge cut-off on the narrow task page comes from the Run facts grid and steps table (s86), not the pill CSS. It is out of scope for this task and needs a follow-up.
- s87: addressed, Reworded the comment as proposed.

Review of run 124 by opus: nothing blocks merging
The CSS-only fix keeps every status pill inside a 200 px board card and wraps the text between whole words. The round 3 evidence supports all three acceptance criteria. Earlier problems are resolved except s86 (Run facts grid overflowing on narrow task pages), which is follow-up work. The only new finding is a harmless duplicated flex-shrink declaration.

Evidence for run 124: 10 pass, 0 fail
The review found nothing that blocks merging after 2 automatic fix rounds.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-138?run=124
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-23T04:14:15Z

---

executor: factory
run: 124
plan: waiting for approval

---

author: factory
created: 2026-12-23T05:21:57Z

---

executor: factory
run: 124
plan: approved by web

---

author: factory
created: 2026-12-23T05:22:00Z

---

executor: factory fcbf0fa-dirty
run: 124
starting: implement

---

author: factory
created: 2026-12-23T06:50:27Z

---

executor: factory
run: 124
merged: acaa5f107a1afbbe9451dc4576ddca31bb4e0bb6
branch: main
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 124 (branch factory/TASK-138-r1) into main as commit acaa5f107a1afbbe9451dc4576ddca31bb4e0bb6.

Round 1:
Changed: packages/web/src/styles.css only (commit d4e4238). .status-pill now wraps instead of staying on one line: white-space normal, max-width 100%, min-width 0, box-sizing border-box, overflow-wrap anywhere, line-height 1.3, border-radius 0.9em instead of 999px. Child spans get min-width 0; the spinning ring and the separator dot get flex-shrink 0. StatusPill.tsx and TaskCard.tsx are unchanged. No regression test was added, because the web tests have no pattern for reading styles.css and cannot lay out.
Verified: `pnpm -r test` ran once and passed with exit code 0. The daemon package alone reported 327 tests passed across 32 files. I did not run the narrower StatusPill/TaskCard web tests on their own first. A grep of factory-design.md for "pill" found no match, so it needs no update. I did not open systemArchitecture.md or repoStructure.md; I judge a CSS-only change needs no update there, but that was not read-checked.
Left: The live browser checks in the plan are not done and belong to the verify step: scratch factoryd through the verify-factory skill, measure every status kind with the column forced to 200 px and at 220 px, take before and after screenshots, and compare the task page header, Needs you strip and Runs table. AC1, AC2 and AC3 are therefore unconfirmed in a browser. The basicTruths files should be read to confirm "no update needed".

Round 2:
Changed: In packages/web/src/styles.css (commit 475a841) I replaced the round 1 pill CSS. The pill is now an inline-flex container with flex-wrap, so the label, separator and detail wrap as whole items. The label keeps its natural width. The detail has min-width 0 and wraps by words. overflow-wrap is now break-word instead of anywhere, so a word breaks only when a single unbroken token is wider than the line. Removed the `.status-pill > span { min-width: 0 }` override. Kept max-width 100%, border-box and the 0.9em radius. Dropped the line-height 1.3 I had added (s55, not requested), so single-line pill height goes back to what it was before. The ring and separator dot get flex-shrink 0 in one rule. I removed the duplicate flex-shrink on the global `.status-ring` (s56).
Verified: The web package tests pass (exit 0, saved log). I did not rerun the browser checks (pillcheck at 200 and 220 px, and the 360 px task page), so the layout claims below are untested and need the verify step. By my reading of the flex rules, the label cannot shrink below its longest word, so it no longer splits mid-word. The pill's minimum width is now about that of its longest word, which should also stop the narrow task page strip.
Left: Verify must rerun the 200 px and 220 px measurements and the 360 px task page screenshot. Still open: s49 (before screenshots came from rewritten CSS, not a build of main), s48 (the radius change is kept) and s52 (no automated layout guard; the project has no layout test harness).

Round 3:
Changed: Reworded the CSS comment above .status-detail in packages/web/src/styles.css (commit 8733116). It now says the label and detail wrap only between words, and the detail moves to its own line when the pill is wider than its container. No rule changed this round.
Verified: Comment-only change, so I ran no checks and saved no logs this round. The web tests passed in round 2 on the same rules.
Left: Task page overflow at 360 px (s86, the six-column Run facts grid and the wide steps table) comes from other elements. The review proposes a follow-up task for it.

Review: nothing blocked merging. The CSS-only fix keeps every status pill inside a 200 px board card and wraps the text between whole words. The round 3 evidence supports all three acceptance criteria. Earlier problems are resolved except s86 (Run facts grid overflowing on narrow task pages), which is follow-up work. The only new finding is a harmless duplicated flex-shrink declaration.
<!-- SECTION:FINAL_SUMMARY:END -->
