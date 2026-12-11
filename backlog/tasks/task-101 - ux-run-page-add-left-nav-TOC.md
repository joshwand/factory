---
id: TASK-101
title: 'ux: run page: add left nav TOC'
status: Done
assignee:
  - '@factory'
created_date: '2026-12-10T14:26:00Z'
updated_date: '2026-12-11T04:58:47Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
sticky TOC left nav for easier navigation to sections on page
<!-- SECTION:DESCRIPTION:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 66 verification plan

### Implementation plan

## Mockup for review (step 0)

I cannot save files in this step, so the mockup is below as text wireframes. If you want a clickable HTML mockup or a screenshot instead, the first implementation step can produce it (a static HTML file rendered with headless Playwright) and you can review it before the real code is written. Say so when you approve.

### Wide window (desktop, task with a run)

```
+--------------------------------------------------------------------------------+
| Factory   Board   Runs                                          (app header)    |
+--------------------------------------------------------------------------------+
| TASK-5  ux: run page: add left nav TOC            [In Progress]  (page header)  |
|                                                                                |
|  ON THIS PAGE        +--------------------------------------------------------+ |
|  (sticky)            | Run                                                    | |
|  > Run     <- active | status, step, cost ...                                 | |
|    Evidence          +--------------------------------------------------------+ |
|    Description       | Evidence                                               | |
|    Acceptance crit.  | ...                                                    | |
|    Definition of     +--------------------------------------------------------+ |
|      done            | Description                                            | |
|    Steps             | ...                                                    | |
|    Questions         +--------------------------------------------------------+ |
|    Decisions         | Acceptance criteria                                    | |
|    Diff              | ...                                                    | |
|                      |  (page keeps scrolling; the left column stays put)     | |
|  12rem               +--------------------------------------------------------+ |
+--------------------------------------------------------------------------------+
```

- The nav sticks at 1rem from the top of the window while the content scrolls.
- The active link has a left accent bar, bolder text and `aria-current="true"`. The others are muted text.
- Links appear only for sections that are on the page. A task with no run shows Run, Description, Acceptance criteria and Definition of done. The artifact view shows "Artifact" in place of "Evidence".
- Order of the links matches the order of the sections on the page.

### Narrow window (under about 800px)

```
+--------------------------------+
| TASK-5  ux: ...   [In Progress]|
| On this page: Run | Evidence | |
|   Description | Steps | Diff   |  <- horizontal wrapped row, not sticky
| Run                            |
| ...                            |
+--------------------------------+
```

The nav becomes a wrapped row of links above the content and is not sticky. The alternative is to hide it entirely; the plan uses the stacked row because it keeps the jump links on small screens. Tell me if you prefer hidden.

### Open design choices shown in the mockup

1. Nav label text "On this page" above the links (small caps, muted).
2. Nav width 12rem, content column fills the rest. The 1100px page width limit is lifted for the task page only so diffs are not squeezed.
3. Smooth scroll on click, instant when the user prefers reduced motion.

## Implementation steps

Assumption: "run page" means the task page (`/p/<slug>/t/<TASK-ID>`, optionally `?run=`), because it holds the Run, Evidence, Steps and Diff sections. The `/runs` view is a single table with nothing to navigate.

1. Section list. In `packages/web/src/lib/` add a small pure helper (e.g. `toc.ts`) with `TOC_ID_PREFIX = "section-"` and `sectionId(title)`, which makes a slug id from a section title (lowercase, non-alphanumerics to `-`). Export a type `TocEntry { id; label }`.
2. Give every top-level `section.task-section` an `id` built with `sectionId(...)`:
   - `TaskPage.tsx` (lines about 128 to 264): Subtasks (`FeatureSection`), Run, plan (`PLAN_HEADING`), Evidence / Artifact, Steps, Questions, Decisions, Diff, and the wrapper at line 227 (check which section it is).
   - `TaskParts.tsx`: `Checklist` (line 132, title from props: Acceptance criteria, Definition of done), Task detail (155), Description (163), References (170).
   - The open-questions `QuestionList` (h3 at line 448 of `TaskParts.tsx`): decide its id and label there.
   - Add `scroll-margin-top` in CSS so the sticky nav and header do not cover the heading after a jump.
3. Build the TOC entries in `TaskPage.tsx` in one pure function `buildToc(...)` that takes the same booleans that decide which sections render (shown run, plan awaiting, open questions, subtasks, detail present, references non-empty, closed questions, artifact flag). Do not scan the DOM for headings.
4. New component `TaskToc.tsx`: `<nav aria-label="Page sections">` with a `<ul>` of `<a href="#section-id">` links. Use an IntersectionObserver in an effect to mark the section nearest the top with `aria-current="true"` and an `.active` class. Click handler: `preventDefault`, then `scrollIntoView({behavior:"smooth", block:"start"})`. The app uses a path-based router (`useRoute.tsx`), so check that plain `#hash` links are not intercepted and that the path and query string stay unchanged. Respect `prefers-reduced-motion`. If `IntersectionObserver` is missing (jsdom), skip the observer so existing tests pass.
5. Layout. Wrap the page body in `TaskPage.tsx` in `.task-layout { display:grid; grid-template-columns: 12rem minmax(0,1fr); gap:1.5rem }`. Nav: `position: sticky; top: 1rem; align-self: start; max-height: calc(100vh - 2rem); overflow:auto`. Keep loading and error branches without a nav. Add `main.main-wide` for the task route in `App.tsx`. Under 800px, `@media` stacks the nav above the content as a wrapped row, not sticky.
6. Tests (vitest, next to existing ones): `buildToc` for each combination (no run, run with plan, artifact view, subtasks, no detail); `TaskToc` links have hrefs matching ids; a TaskPage test that each TOC link has a matching element id. Note `TaskPage.reply.test.tsx` line 108 queries `.task-section > h3`, so keep that structure (the nav must not use `.task-section`).
7. Run `pnpm -r build`, `pnpm -r test` and lint/typecheck from `_memory/basicTruths/theTechContext.md`.

### Verification plan

### Setup

I will launch a scratch daemon with the verify-factory skill (`$S/launch.sh`, then `$S/doctor.sh`), as a fresh build because the web bundle changes. I will use only seeded tasks (TASK-1 to TASK-6) and `$S/seed-agent-task.sh blocked` (free). No agent-spend checks are planned, so the cost is $0, under the $2 allowance. I will run `$S/cleanup.sh` afterwards and confirm port 4747 is untouched.

### Acceptance criteria and definition of done

The task lists no numbered acceptance criteria or definition of done items, only the description "sticky TOC left nav for easier navigation to sections on page". If numbered items appear, I will map each to a check below. Until then:

1. **Nav present.** `$S/drive.py snap /p/vf-demo/t/TASK-5 t5 --focus 'nav[aria-label="Page sections"]'` gives a cropped screenshot, the full-page screenshot and an ARIA snapshot. Expected: a left nav listing the sections on the page, matching the approved mockup (width, active accent, "On this page" label).
2. **Links match sections.** A short Playwright script built on the `Page` helper in `drive.py` checks that each nav link's target id exists and that clicking scrolls that section's h3 into view. Output: PASS/FAIL log.
3. **Sticky.** Scroll to the bottom of a tall page and screenshot it with the nav still visible at the left; assert the nav's bounding box top stays within the viewport.
4. **Active highlight.** After a click or scroll, `aria-current` is on the link of the section nearest the top (ARIA snapshot).
5. **Conditional sections.** Compare a no-run To Do task, a task with a run (Steps, Decisions, Diff, Evidence), the blocked-run task, and `?artifact=<path>` (entry reads Artifact). Each nav lists only the sections on the page.

### Edge cases

- Loading and 404 (`/p/vf-demo/t/TASK-999`): no nav, no error banner.
- 600px viewport: nav stacks as a wrapped row, not sticky, no horizontal overflow (screenshot).
- URL path and `?run=` do not change after a click; reload still shows the task page; Back returns to the board.
- Live refresh through the stream does not reset scroll or the nav.
- Keyboard: Tab reaches links, Enter jumps, `scroll-margin-top` keeps the heading visible.
- Wide diffs and the evidence panel are not squeezed by the new column.

### Nearby features to re-check

Board (`$S/drive.py journey board`), `journey task-page`, `journey runs`, `journey blocked-run` after seeding, and the reply form. Page-wide health lines (no `.error-banner`, console errors or failed requests) on every shot; full-page screenshots are the regression reference.

### Automated

`pnpm -r build`, `pnpm -r test` (including new `buildToc`, `TaskToc` and TaskPage tests), lint and typecheck, with output pasted into the evidence. Any failure is reported with its output.

<!-- factory:end run 66 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session c4679b20-a374-42b8-8ea6-1a039bf6cecc:
Changed: The task page has a left "On this page" nav that lists the sections actually on the page and highlights the one near the top. Committed as df63e48. New files: lib/toc.ts (section ids, buildToc) and components/TaskToc.tsx. TaskPage.tsx and TaskParts.tsx now give every section an id. The layout is a 12rem nav column plus content, with the nav sticky. Under 800px the nav becomes a wrapped row and is not sticky. The task route now uses `main-wide`, so the 1100px width limit no longer applies to it.
Verified: `pnpm -r typecheck`, `pnpm -r build` and `pnpm -r test` all pass. Web: 320 of 320 tests, including new tests for buildToc, TaskToc and a TaskPage check that every nav link has a matching section id. Core: 845 passed, 3 skipped. Daemon: 267 passed. No lint script exists in the repo, so none was run. I did not run the live visual checks from the verification plan (screenshots, sticky behaviour, 600px layout, keyboard); those are left for the verify step.
Left: Live verification with the scratch daemon: nav screenshots, sticky scrolling, active highlight, 600px stacked layout, no nav on the 404 page, and the URL staying unchanged after a click. The "Open questions" label and the section ids are my own choices, since the plan left them open. Clicking a link does not add a #hash to the URL. The active highlight is updated from scroll events instead of an IntersectionObserver.
Evidence: /Users/josh/.factory/runs/66/evidence/typecheck.log: typecheck output for all packages, passing.
/Users/josh/.factory/runs/66/evidence/build.log: build output for all packages, passing.
/Users/josh/.factory/runs/66/evidence/test.log: full `pnpm -r test` output, with the pass counts above.
/Users/josh/.factory/runs/66/evidence/web-test.log: web package tests on their own, 23 files and 320 tests passing.

Review of run 66 by opus: blocks merging
The sticky left nav works and its links reach real sections. However, the TOC shows an "Open questions" entry pointing at an empty section when all of a run's questions are answered, and after a click on a short section the highlight moves to the next link. The change also removes the 1100px width cap from the task page without being asked; that should come out or be replaced by a cap that only adds room for the nav.

Fix round 2 (review), session c4679b20-a374-42b8-8ea6-1a039bf6cecc:
Changed: Round 2 fixes, committed as 1c6d61c. (1) The "Open questions" nav entry now appears only when a question is unanswered. It is labelled with the real heading ("Question from the agent" or "Questions from the agent", by count), and the section gets its id only then. (2) A click on a nav link now freezes the scroll-driven highlight until the browser fires `scrollend`, or after 1s for browsers without it, so the clicked link stays current. (3) I removed `main-wide` from the task page and added `main-task`, which caps the width at 1100px plus the nav column. (4) TaskPage.tsx now computes the plan, questions and subtask conditions once and uses them for both the nav and the sections, so the two can't drift apart.
Verified: Web typecheck, the full `pnpm -r typecheck` and `pnpm -r build` pass. Web tests: 324 of 324 pass. New tests cover three cases. An all-answered run has no open-questions entry and no empty section. An open question links to a section whose heading matches the label. A scroll event after a click leaves the clicked link current until `scrollend`. I did not re-run the core and daemon test suites this round, since only web files changed. No live app check was done; that is left for the verify step.
Left: Live verification: confirm the wide-viewport width cap at 1920px and above, the highlight after clicking short sections, and the 600px layout. The Steps-table overflow at 600px was not compared against the base commit.
Evidence: /Users/josh/.factory/runs/66/evidence/round-2/web-test.log: web tests, 324 of 324 passing.
/Users/josh/.factory/runs/66/evidence/round-2/typecheck.log: `pnpm typecheck` output for all packages.
/Users/josh/.factory/runs/66/evidence/round-2/build.log: `pnpm -r build` output for all packages.
/Users/josh/.factory/runs/66/evidence/round-2/web-typecheck.log: web package typecheck.

Review of run 66 by opus: blocks merging
Two of the three earlier blocking findings are fixed: the open-questions entry now appears only when a question is open, and the task page width is capped again. The highlight after a click is only partly fixed. Once scrolling stops, the highlight still moves off any clicked section the page cannot scroll up to the active line, and the new test asserts that behaviour. A smaller bug: a section list change during the scroll lock can leave the highlight frozen in browsers without `scrollend`.

Fix round 3 (review), session c4679b20-a374-42b8-8ea6-1a039bf6cecc:
Changed: Fixed the active-highlight bug in `TaskToc.tsx`, committed as 94cf49b. A clicked link now stays current until the reader scrolls by hand (wheel, touch, key press or pointer press). This holds even when the page cannot scroll that section up to the active line. I removed the 1s lock timer and the `scrollend` handling. That also removes the stuck-lock risk when the entries change mid-scroll, and the case of clicking a section that is already in place. If the pinned section disappears after a refresh, the pin is ignored and the highlight follows the scroll position again.
Verified: Web tests: 324 of 324 pass. I rewrote the click test to assert the new behaviour. After a click, scroll and `scrollend` events leave the clicked link current even though another section sits above the active line. A wheel event then lets the highlight follow the scroll position. Web typecheck and `pnpm -r build` pass. I did not run the core and daemon test suites this round, since only web files changed. Nothing was checked in a live browser.
Left: Live check that clicking Evidence through Diff keeps that link current on a short page. Not done: link labels are not compared to headings in the full-page test (except for the open-questions entry), and the plan and Task detail sections have no full-page test. The Safari behaviour, the 600px overflow comparison against the base commit, and a rerun of the board journey on a clean daemon are also open.
Evidence: /Users/josh/.factory/runs/66/evidence/round-3/web-test.log: web tests, 324 of 324 passing.
/Users/josh/.factory/runs/66/evidence/round-3/web-typecheck.log: web package typecheck.
/Users/josh/.factory/runs/66/evidence/round-3/build.log: `pnpm -r build` output for all packages.

Review of run 66 by opus: nothing blocks merging
All three blocking findings from round 2 are now addressed: a clicked TOC link stays highlighted until the reader scrolls by hand, and the timer that could stick is gone. The test now expects the clicked link to stay highlighted. What remains is minor: an untested scrollbar-drag case, a test step that fires an unused scrollend event, and gaps in live checks.

Evidence for run 66: 5 pass, 2 fail
Failing: check 4, check 5
The review found nothing that blocks merging after 2 automatic fix rounds.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-101?run=66

Fix round 4 (human comment), session c4679b20-a374-42b8-8ea6-1a039bf6cecc:
Changed: The nav now builds itself from the headings on the page, so it follows whatever sections and evidence content exist, including the TASK-82 evidence page when it merges. Committed as f92e6f3. I removed `buildToc`, the hardcoded section titles and ids, and the open-questions special case, and restored TaskPage.tsx and TaskParts.tsx to their original section markup apart from the layout wrapper. The new `scanToc` in `lib/toc.ts` lists the first heading of each `section.task-section`, skipping sections with no heading. Under each section it lists the shallowest heading level (h1, h2 or h3) found in its `.evidence-markdown` content as indented sub-entries. It gives any heading without an id a unique `toc-…` id. `TaskToc` takes a ref to the content container and rescans through a MutationObserver (one rescan per animation frame) when content loads or changes. I kept the sticky layout, the click pin and the width cap.
Verified: Web tests: 325 of 325 pass. Web typecheck and `pnpm -r build` pass. New unit tests for `scanToc` use synthetic evidence-style markup (h1/h2 headings under a section): ids, sections without headings, nested document headings, the shallowest-level rule, id uniqueness. `TaskToc` tests cover links built from the page, links added and removed when sections appear and disappear, and the click pin. TaskPage tests check that the nav labels equal the section headings in order, that every link has a target, and the open-question and all-answered cases. I did not render the real TASK-82 evidence page. Its markdown renders headings inside `.evidence-markdown`, which `scanToc` handles generically, but I did not run it live. I did not run the core and daemon suites, since only web files changed.
Left: Live check, after TASK-82 merges or on a run with the new evidence page, that its headings appear as sub-entries and that the nav stays readable if it has many. If TASK-82 changes the evidence container's class name, update `TOC_DOCUMENT_SELECTOR` in `lib/toc.ts`.
Evidence: /Users/josh/.factory/runs/66/evidence/round-4/web-test.log: web tests, 325 of 325 passing.
/Users/josh/.factory/runs/66/evidence/round-4/web-typecheck.log: web package typecheck.
/Users/josh/.factory/runs/66/evidence/round-4/build.log: `pnpm -r build` output for all packages.

Review of run 66 by opus: nothing blocks merging
The nav now builds its links by scanning the rendered sections with a MutationObserver. The three findings that blocked in earlier rounds (open-questions entry, highlight after a click, width cap) stay fixed, and the tests cover them. What remains is minor and does not block: scroll-margin sits on the section instead of the heading the click scrolls to, and the artifact view, evidence sub-headings, live refresh and long pages were never checked live.

Evidence for run 66: 6 pass, 6 fail
Failing: AC 1, AC 2, AC 3, AC 4, AC 5, check 2
The review found nothing that blocks merging after 2 automatic fix rounds.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-101?run=66

Fix round 5 (human comment), session c4679b20-a374-42b8-8ea6-1a039bf6cecc:
Changed: No product code changed this round, so the four points are added as unit tests, committed as 26faa9e. Factory owns the verification plan, so I could not edit it. The four checks for the verify step are listed under `left`. New unit tests: `scanToc` on an artifact-style section whose viewer adds a second h3 gives one "Artifact" entry; re-rendering a document's headings gives the same ids; the nav keeps the same links, hrefs and current link when a section's rendered content is replaced.
Verified: Web tests: 334 of 334 pass (25 files). Web typecheck passes. These are jsdom unit tests with synthetic markup, not live checks. Nothing was run against a real daemon, a real ArtifactViewer or a long page.
Left: Live checks to add to the verification plan, for the verify step: (1) Open `?artifact=<path>` on a task with a run. Expect one "Artifact" nav entry with no extra entry for the viewer's artifact-title heading, and a working jump. (2) View a run whose evidence includes a document with headings (the TASK-82 page or a hand-made evidence file). Expect indented depth-1 entries that jump correctly. (3) Trigger a stream refresh, for example by seeding a state change, and check that the scroll position, the nav links and the current link do not reset or flicker. (4) Check sticky on a long page with a large diff, scrolling to the bottom and clicking links, and also check the wide viewport (1920px) and the 600px layout.
Evidence: /Users/josh/.factory/runs/66/evidence/round-5/web-test.log: web tests, 334 of 334 passing.
/Users/josh/.factory/runs/66/evidence/round-5/web-typecheck.log: web package typecheck.

Review of run 66 by opus: nothing blocks merging
No blocking findings: the round 4 review had none, and the three findings that blocked in earlier rounds (the answered-questions entry, the clicked link losing its highlight, the lost width cap) are still fixed. The DOM-scan left nav meets the task description and breaks no CLAUDE.md rule. What remains is minor: an ineffective scroll-margin on clicked headings, no measurement of how often the nav rescans, and no live check of the artifact view, evidence headings or live refresh.

Evidence for run 66: 6 pass, 0 fail
The review found nothing that blocks merging after 2 automatic fix rounds.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-101?run=66
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-11T03:04:30Z

---

executor: factory
run: 66
plan: waiting for approval

---

author: factory
created: 2026-12-11T03:06:02Z

---

executor: factory
run: 66
plan: sent back by web; revising to version 2
comment: make a mockup for me to review

---

author: factory
created: 2026-12-11T03:06:30Z

---

executor: factory
run: 66
plan: waiting for approval

---

author: factory
created: 2026-12-11T03:10:21Z

---

executor: factory
run: 66
plan: approved by web

---

author: factory
created: 2026-12-11T03:10:23Z

---

executor: factory 5eb57de-dirty
run: 66
starting: implement

---

author: factory
created: 2026-12-11T03:38:35Z

---

executor: factory
run: 66
sent back by: web
fix round: 4
comment: this needs to be dynamically generated based on the content of the page-- look at unmerged TASK-82 branch, this will break once that's merged.

---

author: factory
created: 2026-12-11T03:58:13Z

---

executor: factory
run: 66
sent back by: web
fix round: 5
comment: add the following to the verification plan:
- ?artifact=<path> was not run live, and with the DOM scan no unit test covers it either. The section heading changes to "Artifact" and ArtifactViewer adds a second h3 (artifact-title). scanToc takes only the first h3, so this should be correct, but no check shows it.
Evidence documents with headings (the depth-1 entries) were not run live. The seed data has no evidence file, so only toc.test.ts covers them.
- Live refresh: the scroll position and nav during a stream refresh were not checked. Under the new design this matters more. Each refresh of the evidence HTML (dangerouslySetInnerHTML) replaces those headings, the observer rescans, and the ids come back with the same slugs. That should be stable, but nobody checked it.
- No long-page check: sticky was tested only on short seed pages, with no large diff.

---

author: factory
created: 2026-12-11T04:58:44Z

---

executor: factory
run: 66
merged: d23659f4b8e3bb40991fbc746e28f33d5cc0f4e9
branch: main
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 66 (branch factory/TASK-101-r1) into main as commit d23659f4b8e3bb40991fbc746e28f33d5cc0f4e9.

Round 1:
Changed: The task page has a left "On this page" nav that lists the sections actually on the page and highlights the one near the top. Committed as df63e48. New files: lib/toc.ts (section ids, buildToc) and components/TaskToc.tsx. TaskPage.tsx and TaskParts.tsx now give every section an id. The layout is a 12rem nav column plus content, with the nav sticky. Under 800px the nav becomes a wrapped row and is not sticky. The task route now uses `main-wide`, so the 1100px width limit no longer applies to it.
Verified: `pnpm -r typecheck`, `pnpm -r build` and `pnpm -r test` all pass. Web: 320 of 320 tests, including new tests for buildToc, TaskToc and a TaskPage check that every nav link has a matching section id. Core: 845 passed, 3 skipped. Daemon: 267 passed. No lint script exists in the repo, so none was run. I did not run the live visual checks from the verification plan (screenshots, sticky behaviour, 600px layout, keyboard); those are left for the verify step.
Left: Live verification with the scratch daemon: nav screenshots, sticky scrolling, active highlight, 600px stacked layout, no nav on the 404 page, and the URL staying unchanged after a click. The "Open questions" label and the section ids are my own choices, since the plan left them open. Clicking a link does not add a #hash to the URL. The active highlight is updated from scroll events instead of an IntersectionObserver.

Round 2:
Changed: Round 2 fixes, committed as 1c6d61c. (1) The "Open questions" nav entry now appears only when a question is unanswered. It is labelled with the real heading ("Question from the agent" or "Questions from the agent", by count), and the section gets its id only then. (2) A click on a nav link now freezes the scroll-driven highlight until the browser fires `scrollend`, or after 1s for browsers without it, so the clicked link stays current. (3) I removed `main-wide` from the task page and added `main-task`, which caps the width at 1100px plus the nav column. (4) TaskPage.tsx now computes the plan, questions and subtask conditions once and uses them for both the nav and the sections, so the two can't drift apart.
Verified: Web typecheck, the full `pnpm -r typecheck` and `pnpm -r build` pass. Web tests: 324 of 324 pass. New tests cover three cases. An all-answered run has no open-questions entry and no empty section. An open question links to a section whose heading matches the label. A scroll event after a click leaves the clicked link current until `scrollend`. I did not re-run the core and daemon test suites this round, since only web files changed. No live app check was done; that is left for the verify step.
Left: Live verification: confirm the wide-viewport width cap at 1920px and above, the highlight after clicking short sections, and the 600px layout. The Steps-table overflow at 600px was not compared against the base commit.

Round 3:
Changed: Fixed the active-highlight bug in `TaskToc.tsx`, committed as 94cf49b. A clicked link now stays current until the reader scrolls by hand (wheel, touch, key press or pointer press). This holds even when the page cannot scroll that section up to the active line. I removed the 1s lock timer and the `scrollend` handling. That also removes the stuck-lock risk when the entries change mid-scroll, and the case of clicking a section that is already in place. If the pinned section disappears after a refresh, the pin is ignored and the highlight follows the scroll position again.
Verified: Web tests: 324 of 324 pass. I rewrote the click test to assert the new behaviour. After a click, scroll and `scrollend` events leave the clicked link current even though another section sits above the active line. A wheel event then lets the highlight follow the scroll position. Web typecheck and `pnpm -r build` pass. I did not run the core and daemon test suites this round, since only web files changed. Nothing was checked in a live browser.
Left: Live check that clicking Evidence through Diff keeps that link current on a short page. Not done: link labels are not compared to headings in the full-page test (except for the open-questions entry), and the plan and Task detail sections have no full-page test. The Safari behaviour, the 600px overflow comparison against the base commit, and a rerun of the board journey on a clean daemon are also open.

Round 4:
Changed: The nav now builds itself from the headings on the page, so it follows whatever sections and evidence content exist, including the TASK-82 evidence page when it merges. Committed as f92e6f3. I removed `buildToc`, the hardcoded section titles and ids, and the open-questions special case, and restored TaskPage.tsx and TaskParts.tsx to their original section markup apart from the layout wrapper. The new `scanToc` in `lib/toc.ts` lists the first heading of each `section.task-section`, skipping sections with no heading. Under each section it lists the shallowest heading level (h1, h2 or h3) found in its `.evidence-markdown` content as indented sub-entries. It gives any heading without an id a unique `toc-…` id. `TaskToc` takes a ref to the content container and rescans through a MutationObserver (one rescan per animation frame) when content loads or changes. I kept the sticky layout, the click pin and the width cap.
Verified: Web tests: 325 of 325 pass. Web typecheck and `pnpm -r build` pass. New unit tests for `scanToc` use synthetic evidence-style markup (h1/h2 headings under a section): ids, sections without headings, nested document headings, the shallowest-level rule, id uniqueness. `TaskToc` tests cover links built from the page, links added and removed when sections appear and disappear, and the click pin. TaskPage tests check that the nav labels equal the section headings in order, that every link has a target, and the open-question and all-answered cases. I did not render the real TASK-82 evidence page. Its markdown renders headings inside `.evidence-markdown`, which `scanToc` handles generically, but I did not run it live. I did not run the core and daemon suites, since only web files changed.
Left: Live check, after TASK-82 merges or on a run with the new evidence page, that its headings appear as sub-entries and that the nav stays readable if it has many. If TASK-82 changes the evidence container's class name, update `TOC_DOCUMENT_SELECTOR` in `lib/toc.ts`.

Round 5:
Changed: No product code changed this round, so the four points are added as unit tests, committed as 26faa9e. Factory owns the verification plan, so I could not edit it. The four checks for the verify step are listed under `left`. New unit tests: `scanToc` on an artifact-style section whose viewer adds a second h3 gives one "Artifact" entry; re-rendering a document's headings gives the same ids; the nav keeps the same links, hrefs and current link when a section's rendered content is replaced.
Verified: Web tests: 334 of 334 pass (25 files). Web typecheck passes. These are jsdom unit tests with synthetic markup, not live checks. Nothing was run against a real daemon, a real ArtifactViewer or a long page.
Left: Live checks to add to the verification plan, for the verify step: (1) Open `?artifact=<path>` on a task with a run. Expect one "Artifact" nav entry with no extra entry for the viewer's artifact-title heading, and a working jump. (2) View a run whose evidence includes a document with headings (the TASK-82 page or a hand-made evidence file). Expect indented depth-1 entries that jump correctly. (3) Trigger a stream refresh, for example by seeding a state change, and check that the scroll position, the nav links and the current link do not reset or flicker. (4) Check sticky on a long page with a large diff, scrolling to the bottom and clicking links, and also check the wide viewport (1920px) and the 600px layout.

Review: nothing blocked merging. No blocking findings: the round 4 review had none, and the three findings that blocked in earlier rounds (the answered-questions entry, the clicked link losing its highlight, the lost width cap) are still fixed. The DOM-scan left nav meets the task description and breaks no CLAUDE.md rule. What remains is minor: an ineffective scroll-margin on clicked headings, no measurement of how often the nav rescans, and no live check of the artifact view, evidence headings or live refresh.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-2-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
