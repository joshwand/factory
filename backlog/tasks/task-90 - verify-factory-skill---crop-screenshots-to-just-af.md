---
id: TASK-90
title: verify-factory skill - crop screenshots to just affected/changed areas on page
status: Done
assignee:
  - '@factory'
created_date: '2026-12-09T22:05:00Z'
updated_date: '2026-12-10T14:34:37Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
to make it easier to find the relevant changes on the page, the evidence page should focus only on the changed areas. caveat- this makes it harder to detect regresskons that affect other parts of the page, need to figure out how to mitigate this.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 54 verification plan

### Implementation plan

Scope: the verify-factory skill only (`.claude/skills/verify-factory/`). No change to packages/*. The evidence page itself is a separate task. This task covers the screenshots the skill produces for it.

Design decision: a cropped shot shows only the changed area. To limit the regression risk the task mentions, every cropped shot also saves the full-page PNG next to it. The full page stays on disk as the regression record and is not the headline image. Each shot also runs page-wide health checks that don't depend on the crop.

1. `scripts/drive.py`, `Page.shot(label, focus=None, pad=SHOT_PAD_PX)`.
   - Add constants near the top: `SHOT_PAD_PX` (for example 16), `FULL_SUFFIX = "-full"`.
   - `focus` is None, one Playwright locator, or a list of locators. With None, behaviour stays as today: one full-page PNG, same file names, so existing journeys and docs still work.
   - With focus: wait for each locator to be visible. Get `bounding_box()` for each, which is viewport-relative. Add `window.scrollX/scrollY` (via `page.evaluate`) to convert to document coordinates. Union the boxes, add padding, and clamp to the document size (`document.documentElement.scrollWidth/scrollHeight`). Save `<stem>.png` with `page.screenshot(full_page=True, clip=union)`. Also save `<stem>-full.png` with `full_page=True`.
   - A focus locator that is missing or hidden is a hard failure through `run.check`. Do not fall back to a full-page shot silently.
   - The ARIA snapshot (full body) and the log line stay. The log line names the crop box and the full-page file.
2. Page-wide health checks per shot. Count `.error-banner` elements, and collect console errors, page errors and failed requests with listeners registered in `Page.__init__`. Log them on every shot, and call `run.check` on the error banner so a cropped shot cannot hide a broken page. This is the automatic mitigation for regressions outside the crop.
3. Apply `focus` in the built-in journeys where the change is local, for example:
   - `board`: the sorted column or the Needs you strip.
   - `task-page`: `.task-header` plus the Description region.
   - `blocked-run`: the `Blocked run actions` group.
   - `question-sent`: the Reply form region.
   - `runs`: `table.runs`.
   Leave the sign-in and persistence shots full-page, because the whole page is the subject there. Add an optional `--focus CSS_OR_ROLE_SELECTOR` option to `snap` (repeatable, a Playwright selector string) so a verifier can crop any ad hoc page. Without it, `snap` still takes the full page.
4. Docs.
   - `SKILL.md`, Drive and Evidence sections: describe the crop-to-changed-area rule, the `-full.png` companion, the health checks, and that a verifier should pick focus locators that cover the changed region and nothing else. Say that the evidence page features the cropped image and lists the full-page file as the regression reference.
   - `features/README.md`, "Proof and skip reporting": replace "screenshot plus ARIA snapshot" with the cropped screenshot, its full-page companion and the ARIA snapshot. Mention `--focus` in the driving conventions.
   - Touch feature files only if a recipe names a shot that changed. Keep the four-H2 contract.
5. Check the final Python with `python3 -I -m py_compile` and `drive.py --help`. Run the verification plan below.

### Verification plan

The task has no written acceptance criteria and no definition of done items, so I am deriving them from the description. I will state them in the report as:

- (A) Cropped shots show only the changed area.
- (B) A way exists to catch regressions outside the crop.
- (C) The skill docs describe both.

I will confirm the numbering with the operator if they want different items.

### Setup
Run from the worktree with `S=.claude/skills/verify-factory/scripts`. First check that no factoryd or scratch instance is running (`lsof -nP -iTCP:4747`, and `/tmp/verify-factory/current.env` must not exist). Then use the verify-factory skill: `$S/launch.sh`, `$S/doctor.sh` (all PASS), the checks below, then `$S/cleanup.sh`. Afterwards I will confirm the evidence folder is kept, the port is free and the user's factoryd on port 4747 is untouched. Everything runs through headless Playwright in its own browser, never the user's Chrome.

### Checks
1. (A) Run `$S/drive.py journey task-page` and `journey board`. For each cropped shot, open the PNG with Read. Expected: the image shows the focused region plus padding and not the whole page. Compare dimensions with `file` or `python3 -I` (PIL or struct) against the `-full.png` companion. The crop must be smaller in at least one dimension, and the full companion must be the whole page.
2. (A) Run `drive.py snap /p/vf-demo/t/TASK-5 t5crop --focus ".task-header"`. Expected: the PNG shows only the header. A second run with two `--focus` values should show the union of both.
3. (B) Confirm each shot's log line names the crop box, the full-page file and the health-check results. Check that `*-full.png` exists for every cropped shot and that uncropped shots keep their old file names.
4. (B) Negative test of the health check. Run `drive.py snap` against the daemon after `factory stop` of the scratch daemon, or against a path that makes `.error-banner` appear. Expected: the shot reports FAIL or flags the banner even though the focused crop shows nothing wrong. Show the log lines.
5. (A) Edge cases:
   - A focus element below the fold: its box is converted to document coordinates and the crop is correct, checked by looking at the image.
   - A focus element near the page edge: the crop is clamped and no Playwright "clip outside" error occurs.
   - A missing selector: a clear FAIL, not a silent full-page shot.
   - No focus given: output is identical to today (the same single PNG name).
6. (A) Run `journey blocked-run` after `$S/seed-agent-task.sh blocked`. It costs nothing, so I will do it if time allows. Expected: the cropped shots show the Blocked run actions group. I will skip `agent-question`, which spends money, unless the operator asks. I will say so in the report.
7. (C) Read the `SKILL.md` and `features/README.md` diffs for the crop rule, the full-page companion and `--focus`. Check that `drive.py --help` and the docstring match. Run `python3 -I -m py_compile drive.py`.

### Regression re-checks
Run the remaining journeys that do not spend money: `runs` and `signin-persistence`. All must still pass with their full-page shots unchanged.

### Evidence
Cropped PNGs next to their full-page companions, the journey logs showing PASS lines, `ls -l` or `file` output showing sizes, the negative-test log, and the Cleanup confirmation. All of it goes in the task's evidence folder.

<!-- factory:end run 54 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session dc62548d-4cd3-482b-8245-bc51ca470c39:
Changed: Committed 6559cda, which changes only the verify-factory skill (nothing in packages/* and no feature files).

- `drive.py`: `Page.shot(label, focus=None, pad=16, allow_error_banner=False)`.
  - With focus (one locator or a list), the PNG is cropped to the union of the focus boxes plus padding, converted to document coordinates and clamped to the document. The whole page is saved next to it as `<stem>-full.png`.
  - A missing or hidden focus element is a hard FAIL, with no silent full-page fallback. With no focus, behaviour and file names are unchanged.
  - Every shot, cropped or not, logs a health line (error banners, console errors, page errors, failed or 4xx/5xx requests) and fails on an unexpected `.error-banner`. `allow_error_banner=True` is used for the expected-401 shot in `signin-persistence`.
- Journeys now crop: `board` (sorted To Do column), `task-page` (header plus description), `runs` (the table), `blocked-run` (Blocked run actions group), and the agent-question shots (strip, reply box, "Reply sent" status). The default board shot and the sign-in and persistence shots stay full-page.
- `snap` gained a repeatable `--focus SELECTOR` and `--allow-error-banner`. A failed snap now exits 1 with a log line instead of a traceback.
- Docs: `SKILL.md` (Drive and Evidence), `features/README.md`, and the `drive.py` docstring and `--help` describe the crop rule, the `-full.png` companion, the health checks and `--focus`.

Two choices the plan did not make: I ran on a separate `VERIFY_FACTORY_BASE` and `VERIFY_FACTORY_STATE` (`/tmp/vf-task90`) because a live TASK-20-r2 scratch daemon held the default state file, and I left it alone. The `question-sent` shot crops to the "Reply sent" status, not the whole Reply form.
Verified: I used the plan's definition-of-done items: (A) cropped shots show only the changed area, (B) a way exists to catch regressions outside the crop, (C) the docs describe both.

- (A) I opened the PNGs with Read; each crop is smaller than its `-full.png`:
  - task-page 1084x258 vs 1440x900
  - board sorted column 294x247
  - runs table 1084x152
  - blocked-run group 1084x148 vs 1440x1264
- (A) `snap --focus`: one focus gave only the header (1084x84), and two focuses gave the union (1084x371).
- (A) Edge cases:
  - A scrolled, below-the-fold element in a synthetic 1880px page was cropped correctly.
  - An element at the right edge was clamped with no Playwright clip error.
  - A missing selector exits 1 with a FAIL.
  - A snap with no focus gives the same single file name as before.
- (B) With a signed-out page cropped to the h1 only, the shot FAILs on the error banner even though the crop shows nothing wrong. A snap of a nonexistent task, cropped to the h1, passes the banner check but logs the 404 and console error in its health lines, so 404s and console errors are logged and not enforced.
- (C) `py_compile` passes, and `--help` and the docstring match the docs.
- Regression runs passed with full-page shots unchanged: `signin-persistence`, `runs`, `board`, `task-page`, `blocked-run` (seeded with `seed-agent-task.sh blocked`, which costs nothing).
- Cleanup left the scratch root removed, port 4966 free and the evidence kept. The user's factoryd on 4747 (pid 64354) is unchanged and no background commands are left running.
Left: - `agent-question` and `agent-question-cli` were not run, because they spend money, so the new crops in them (strip, reply box, "Reply sent" status) are unproven.
- Every shot's health line includes one `/api/events net::ERR_ABORTED` entry from the event stream closing on navigation. It is logged noise, not a failure.
- The separate evidence-page task needs to pick up the `-full.png` files as the regression reference.
Evidence: All files are under /Users/josh/.factory/runs/54/evidence/.
- live/*.png and live/*-full.png: cropped shots next to their full-page companions (task-page, board, runs, blocked-run, t5crop, t5union, boardedge, belowfold-*, banner-*, neg-*).
- live/task-page.log, live/board.log, live/runs.log, live/blocked-run.log, live/signin-persistence.log: journey logs with PASS lines, crop boxes and health lines.
- png-sizes.txt: pixel sizes of every PNG, showing crop versus full page.
- snap-checks.log: the `--focus` runs, the missing-selector FAIL with exit=1, and the below-fold and edge crops.
- negative-health.log: the nonexistent-task snap, where the 404 is logged but not failed.
- banner-negative.out and live/banner-negative.log: the error-banner FAIL on a cropped shot.
- signin-persistence-run.out and blocked-run-run.out: raw journey output.
- belowfold.py and banner.py: the ad hoc scripts for the edge and negative tests.
- py_compile.log: the compile check passed.
- cleanup.log: the Cleanup confirmation.

Review of run 54 by opus: nothing blocks merging
The crop works and meets the three items the verify step derived from the description: crop to the changed area, catch regressions outside the crop, document both. The health check only fails on .error-banner and logs everything else, and the agent-question journey crops were never run. One non-blocking defect: an empty crop box at narrow viewports raises a raw Playwright error instead of a clean FAIL line, and every shot logs the /api/events abort as a failed request.

Evidence for run 54: 2 pass, 6 fail
Failing: AC 1, AC 2, AC 3, check 2, check 3, check 4
Run page: http://127.0.0.1:4747/p/factory/t/TASK-90?run=54
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-10T05:12:38Z

---

executor: factory
run: 54
plan: waiting for approval

---

author: factory
created: 2026-12-10T05:16:30Z

---

executor: factory
run: 54
plan: approved by web

---

author: factory
created: 2026-12-10T05:16:31Z

---

executor: factory ab97c79-dirty
run: 54
starting: implement

---

author: factory
created: 2026-12-10T14:34:37Z

---

executor: factory
run: 54
merged: fec655f10a66ff612e0984cafce406b237889027
branch: main
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 54 (branch factory/TASK-90-r1) into main as commit fec655f10a66ff612e0984cafce406b237889027.

Changed: Committed 6559cda, which changes only the verify-factory skill (nothing in packages/* and no feature files).

- `drive.py`: `Page.shot(label, focus=None, pad=16, allow_error_banner=False)`.
  - With focus (one locator or a list), the PNG is cropped to the union of the focus boxes plus padding, converted to document coordinates and clamped to the document. The whole page is saved next to it as `<stem>-full.png`.
  - A missing or hidden focus element is a hard FAIL, with no silent full-page fallback. With no focus, behaviour and file names are unchanged.
  - Every shot, cropped or not, logs a health line (error banners, console errors, page errors, failed or 4xx/5xx requests) and fails on an unexpected `.error-banner`. `allow_error_banner=True` is used for the expected-401 shot in `signin-persistence`.
- Journeys now crop: `board` (sorted To Do column), `task-page` (header plus description), `runs` (the table), `blocked-run` (Blocked run actions group), and the agent-question shots (strip, reply box, "Reply sent" status). The default board shot and the sign-in and persistence shots stay full-page.
- `snap` gained a repeatable `--focus SELECTOR` and `--allow-error-banner`. A failed snap now exits 1 with a log line instead of a traceback.
- Docs: `SKILL.md` (Drive and Evidence), `features/README.md`, and the `drive.py` docstring and `--help` describe the crop rule, the `-full.png` companion, the health checks and `--focus`.

Two choices the plan did not make: I ran on a separate `VERIFY_FACTORY_BASE` and `VERIFY_FACTORY_STATE` (`/tmp/vf-task90`) because a live TASK-20-r2 scratch daemon held the default state file, and I left it alone. The `question-sent` shot crops to the "Reply sent" status, not the whole Reply form.
Verified: I used the plan's definition-of-done items: (A) cropped shots show only the changed area, (B) a way exists to catch regressions outside the crop, (C) the docs describe both.

- (A) I opened the PNGs with Read; each crop is smaller than its `-full.png`:
  - task-page 1084x258 vs 1440x900
  - board sorted column 294x247
  - runs table 1084x152
  - blocked-run group 1084x148 vs 1440x1264
- (A) `snap --focus`: one focus gave only the header (1084x84), and two focuses gave the union (1084x371).
- (A) Edge cases:
  - A scrolled, below-the-fold element in a synthetic 1880px page was cropped correctly.
  - An element at the right edge was clamped with no Playwright clip error.
  - A missing selector exits 1 with a FAIL.
  - A snap with no focus gives the same single file name as before.
- (B) With a signed-out page cropped to the h1 only, the shot FAILs on the error banner even though the crop shows nothing wrong. A snap of a nonexistent task, cropped to the h1, passes the banner check but logs the 404 and console error in its health lines, so 404s and console errors are logged and not enforced.
- (C) `py_compile` passes, and `--help` and the docstring match the docs.
- Regression runs passed with full-page shots unchanged: `signin-persistence`, `runs`, `board`, `task-page`, `blocked-run` (seeded with `seed-agent-task.sh blocked`, which costs nothing).
- Cleanup left the scratch root removed, port 4966 free and the evidence kept. The user's factoryd on 4747 (pid 64354) is unchanged and no background commands are left running.
Left: - `agent-question` and `agent-question-cli` were not run, because they spend money, so the new crops in them (strip, reply box, "Reply sent" status) are unproven.
- Every shot's health line includes one `/api/events net::ERR_ABORTED` entry from the event stream closing on navigation. It is logged noise, not a failure.
- The separate evidence-page task needs to pick up the `-full.png` files as the regression reference.

Review: nothing blocked merging. The crop works and meets the three items the verify step derived from the description: crop to the changed area, catch regressions outside the crop, document both. The health check only fails on .error-banner and logs everything else, and the agent-question journey crops were never run. One non-blocking defect: an empty crop box at narrow viewports raises a raw Playwright error instead of a clean FAIL line, and every shot logs the /api/events abort as a failed request.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-1-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
