---
id: TASK-74
title: update <title> based on current project/page/task display
status: Done
assignee:
  - '@factory'
created_date: '2026-12-06T08:11:00Z'
updated_date: '2026-12-10T05:55:05Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
so i know what tab is what in the browser.
<!-- SECTION:DESCRIPTION:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 53 verification plan

### Implementation plan

The browser tab title is the static `<title>factory</title>` in packages/web/index.html. Nothing in the React app changes `document.title`. The task description is a single line ("so i know what tab is what in the browser") and has no acceptance criteria, so this plan fixes the format below. The operator can change it at approval.

Proposed titles. The app name `factory` always goes last, separated by " · ". The task page includes the task id and, when known, the title:
- Board, all projects: `Board · factory`
- Board, one project (`/p/<slug>` or `?project=`): `<slug> board · factory`
- Runs view: `Runs · factory`, or `<slug> runs · factory` when filtered to a project
- Task page: `TASK-5 <task title> · <slug> · factory`
- Task page whose title is not loaded yet: `TASK-5 · <slug> · factory`
- Not-found page: `Not found · factory`

Steps:

1. Add a pure function `pageTitle(route: Route, state: DataState): string` in a new file, packages/web/src/lib/pageTitle.ts.
   - It takes the `Route` from lib/route.ts and returns a title in the formats above.
   - For the task page it looks up the title in `state.tasks[route.project]` by `taskId`.
   - If the task is not in the list, it falls back to the id alone.
   - Put the " · " separator and the labels in named constants, because the project rules forbid magic values.
   - Reuse `APP_TITLE`. It is exported from App.tsx, and importing it into lib/ would be circular. Either move `APP_TITLE` into lib/pageTitle.ts and re-export it from App.tsx, or pass it in as a parameter.

2. In `App()` in packages/web/src/App.tsx, add `useEffect(() => { document.title = pageTitle(route, data.state); }, [route, data.state])`, or depend on just the computed string.
   - Check packages/web/src/lib/useFactoryData.ts first. Confirm that `state.tasks[project]` is loaded when the route is a task page, since the task id and project come from the URL. If it is not loaded, use the title from the task page's own `fetchTask` result instead.
   - That fallback needs a small callback or context from `TaskPage`. It must not duplicate the fetch.

3. Leave the `<title>factory</title>` in index.html as the initial value before the app mounts. packages/daemon/src/http/static.test.ts uses its own fixture, so it is unaffected.

4. Add unit tests in packages/web/src/lib/pageTitle.test.ts, using the `task()` and project fixtures from lib/fixtures.ts:
   - board with and without a project
   - runs with and without a project
   - task page with a known title
   - task page with an unknown title
   - not-found
   - a task title containing special characters, to confirm nothing is escaped, since `document.title` takes plain text
   - Optionally, add one test in App.test.tsx or a new jsdom test that `document.title` updates after navigation, if the existing test setup supports effects. App.test.tsx renders to an HTML string, where effects do not run, so the pure-function tests carry most of the coverage.

5. Run `export PATH="$HOME/.asdf/shims:$PATH"; pnpm -r build; pnpm -r test` and the repo's lint and typecheck. Do not touch Backlog files.

### Verification plan

The task has no acceptance criteria and no definition-of-done items. Therefore I will check against the behaviours in the implementation plan, using the numbered formats listed there. If the operator adds criteria at approval, I will map each one by its number.

### Unit checks
- Run `pnpm -r test` and show the passing output. It will include the new pageTitle tests, which cover:
  - board with and without a project
  - runs with and without a project
  - task page with a known title
  - task page whose title is unknown
  - not-found
  - a title containing `<`, `&` and quotes, to confirm the text is passed through unchanged
- Run the typecheck and lint, and show that they pass.

### Running app (verify-factory skill)
1. Run `$S/launch.sh`, then `$S/doctor.sh`. All checks must PASS, including `version`, so the build is current. The scratch project is vf-demo, with TASK-1 to TASK-6.
2. Use the drive.py helpers (`Run`, `Page`, `with_browser`) in headless Playwright, which drive.py already uses in its own Chromium process. Write a small journey, or use `$S/drive.py snap <path> <name>`. For each path, read `page.title()` and save a screenshot as evidence. The expected titles are:
   - `/` gives `Board · factory`.
   - `/p/vf-demo` gives `vf-demo board · factory`.
   - `/runs` gives `Runs · factory`.
   - `/p/vf-demo/t/TASK-5` gives `TASK-5 <seed title> · vf-demo · factory`. Compare it with the heading in `.task-header h2`.
   - `/nonsense` gives `Not found · factory`.
3. Check navigation, because the app is a single-page app. Click the `Board` and `Runs` links, click a card's task-id link, and change the Project select. After each click, check that the title changes without a reload. Also reload a task page directly (a deep link) and check that the title shows the task name once data arrives. Edge case: a brief period with only the id is acceptable.
4. Check the Back-to-board link and the browser back button.
5. Regression checks:
   - `$S/drive.py journey board`
   - `$S/drive.py journey task-page`
   - `$S/drive.py journey runs`
   These must still pass. The heading `factory` (level 1) must be unchanged.
6. Evidence to keep: the title strings per URL in a log, the screenshots, and the passing test output.
7. Run `$S/cleanup.sh` afterwards. Confirm the port is free and the user's factoryd on 4747 is untouched.

### Edge cases
- A task id that does not exist (`/p/vf-demo/t/TASK-999`). Expect the id-only title, with no crash.
- A project slug with special characters. Encoded URLs must decode into the title.
- Long task titles. These are not truncated, because the browser handles that.

<!-- factory:end run 53 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 77f44a75-96b6-4185-ac97-35c2b1b2410a:
Changed: Added packages/web/src/lib/pageTitle.ts, with a pure function pageTitle(route, state) and the APP_TITLE constant. App.tsx re-exports APP_TITLE and sets document.title in a useEffect. Titles: "Board · factory", "<slug> board · factory", "Runs · factory", "<slug> runs · factory", "TASK-5 <title> · <slug> · factory" (id only when the title isn't loaded), "Not found · factory". The task title comes from state.tasks[project], which useFactoryData already loads on a task page, so no extra fetch or TaskPage callback was needed. Added packages/web/src/lib/pageTitle.test.ts. index.html is unchanged. Committed on the branch.
Verified: pnpm -r build and pnpm -r test passed: web 309 tests (including 6 new pageTitle tests), core 788 passed with 3 skipped, daemon 267 passed. pnpm typecheck passed in all three packages. The repo has no lint script, so lint was not run.
Left: The live check with verify-factory and headless Playwright was not run, per the instruction to leave it to the verify step. That covers the title per URL, single-page navigation, deep links, and the TASK-999 case. No jsdom test checks that document.title updates after navigation.
Evidence: /Users/josh/.factory/runs/53/evidence/build-and-test.log: pnpm -r build and pnpm -r test output, all passing
/Users/josh/.factory/runs/53/evidence/typecheck.log: pnpm typecheck output for web, core and daemon, all passing

Review of run 53 by opus: nothing blocks merging
The diff sets document.title for each route (board, runs, task, not found, with or without a project), falls back to the task id until the title loads, and has unit tests for each case. I found no bugs, rule breaks or unrequested changes that need to come out; the move of APP_TITLE into pageTitle.ts is harmless. Two of the verifier's claims are wrong (TaskPage does have a back-to-board link and an h2 that includes the title), but the checks they substituted still cover the behaviour.

Evidence for run 53: 6 pass, 0 fail
Run page: http://127.0.0.1:4747/p/factory/t/TASK-74?run=53
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-10T05:12:00Z

---

executor: factory
run: 53
plan: waiting for approval

---

author: factory
created: 2026-12-10T05:15:53Z

---

executor: factory
run: 53
plan: approved by web

---

author: factory
created: 2026-12-10T05:15:54Z

---

executor: factory ab97c79-dirty
run: 53
starting: implement

---

author: factory
created: 2026-12-10T05:55:05Z

---

executor: factory
run: 53
merged: 79ff0f42b8cfdc8a8fcdd92440915220d4cad7cf
branch: main
merge-time tests: not run

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 53 (branch factory/TASK-74-r1) into main as commit 79ff0f42b8cfdc8a8fcdd92440915220d4cad7cf.

Changed: Added packages/web/src/lib/pageTitle.ts, with a pure function pageTitle(route, state) and the APP_TITLE constant. App.tsx re-exports APP_TITLE and sets document.title in a useEffect. Titles: "Board · factory", "<slug> board · factory", "Runs · factory", "<slug> runs · factory", "TASK-5 <title> · <slug> · factory" (id only when the title isn't loaded), "Not found · factory". The task title comes from state.tasks[project], which useFactoryData already loads on a task page, so no extra fetch or TaskPage callback was needed. Added packages/web/src/lib/pageTitle.test.ts. index.html is unchanged. Committed on the branch.
Verified: pnpm -r build and pnpm -r test passed: web 309 tests (including 6 new pageTitle tests), core 788 passed with 3 skipped, daemon 267 passed. pnpm typecheck passed in all three packages. The repo has no lint script, so lint was not run.
Left: The live check with verify-factory and headless Playwright was not run, per the instruction to leave it to the verify step. That covers the title per URL, single-page navigation, deep links, and the TASK-999 case. No jsdom test checks that document.title updates after navigation.

Review: nothing blocked merging. The diff sets document.title for each route (board, runs, task, not found, with or without a project), falls back to the task id until the title loads, and has unit tests for each case. I found no bugs, rule breaks or unrequested changes that need to come out; the move of APP_TITLE into pageTitle.ts is harmless. Two of the verifier's claims are wrong (TaskPage does have a back-to-board link and an h2 that includes the title), but the checks they substituted still cover the behaviour.
<!-- SECTION:FINAL_SUMMARY:END -->
