---
id: TASK-143
title: REAMDE.md needs some screenshots and/or diagrams
status: Done
assignee:
  - '@factory'
created_date: '2026-12-23T03:35:00Z'
updated_date: '2026-12-23T05:39:30Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
to illustrate what the heck this project is. discuss
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 README.md should show at least one screenshot from docs/images/ near the top, with alt text, that loads when the README is rendered
- [x] #2 README.md should contain a Mermaid diagram of one run (plan, operator approval, implement, verify, review, evidence, operator approval, merge) that renders without a syntax error and uses the step names of docs/workflow.md
- [x] #3 README.md should contain a Mermaid diagram of factory's parts (Backlog.md project, factoryd, Claude Code sessions in worktrees, web app, CLI, FACTORY_HOME) that renders without a syntax error
- [x] #4 Every image in README.md should use an existing repo-relative path and non-empty alt text
- [x] #5 README.md should keep its docs-index markers, prerequisites and quick start commands unchanged
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 123 verification plan

### Implementation plan

1. Edit only README.md (existing generated images in docs/images/ are reused; do not edit images).
2. After the intro paragraph and before "A run goes like this", add `![...](docs/images/board.png)` with a caption sentence saying it is the board with the Needs you strip where runs wait for the operator.
3. Add a ```mermaid flowchart after the numbered run list (or replacing nothing; keep the list). Nodes: task assigned to @factory in ready status -> Plan -> [Operator approves plan] -> Implement -> Verify -> Review (different model) -> Evidence -> [Operator approves result] -> Merge into base branch, task Done. Add edges for send back (plan back to Plan, result back to Implement) and Abort. Use step and status names exactly as the existing README and docs/workflow.md use them; check docs/workflow.md for the send-back target.
4. Add a second ```mermaid diagram in the paragraph about factoryd/CLI/web app ("factory is one background process"): your Backlog.md project (git repo and tasks) <-> factoryd (watcher, engine, web app on 127.0.0.1) -> Claude Code sessions in per-run git worktrees; `factory` CLI and browser -> factoryd; factoryd -> FACTORY_HOME (state.db, logs, runs/evidence, worktrees). Verify names against the "Where things live" section.
5. In quick-start step 5 or 6, add `docs/images/plan-review.png` and `docs/images/evidence-page.png` (alt text describing them) so the reader sees what is approved. Keep them to two or three images total in the README so it stays short.
6. Use repo-relative paths (docs/images/...) so they render on GitHub; every image needs meaningful alt text; keep Mermaid labels plain ASCII, quoted where they contain parentheses or slashes.
7. Follow the update-docs skill: no mapped source area changes, so no other page needs edits; do not touch the docs-index markers. Follow the writing rules (plain prose, no emoji).
8. Render-check the Mermaid blocks locally (e.g. `npx @mermaid-js/mermaid-cli` into a temp dir outside the repo, or a headless Playwright page loading mermaid) and fix any parse errors.

### Verification plan

### Checks per criterion

1 (new). Read the README diff and confirm a screenshot appears in the first screen after the intro; confirm the file path exists under docs/images/ and a headless Playwright render of the README (own browser process, via a markdown-to-HTML render or the GitHub-flavoured preview) shows the image loaded (naturalWidth > 0). Evidence: screenshot of the rendered top of the README.

2 (new). Extract the Mermaid flow diagram and render it with mermaid-cli or headless Playwright; confirm no parse error and that the node labels match the step names in README and docs/workflow.md (plan, implement, verify, review, evidence, merge; two operator approvals). Evidence: rendered PNG of the diagram.

3 (new). Same render for the architecture diagram; compare its component names against the README "Where things live" section and the three packages. Evidence: rendered PNG.

4 (new). Script check: every `![..](path)` in README.md has non-empty alt text and the file exists (a shell loop over grep output). Evidence: command transcript.

5 (new). Confirm the README still contains the docs-index markers, the quick start commands and prerequisites table unchanged (git diff shows additions only, apart from any sentence adjusted to fit figures).

### Edge cases and nearby features
- Mermaid syntax that GitHub's older renderer rejects (unquoted parentheses, special characters): render with the latest mermaid and keep labels simple.
- Relative image paths work from the README at repo root but not from docs/; confirm no docs page links the README images wrongly.
- docs/web-app.md images and the docs-index still render and links in README still resolve (run a link check over README relative links).
- No new screenshots are generated, so the screenshot script is not run; it needs Playwright and fixtures and the images are unchanged.

### Running-app check
No factoryd run is needed because no code or web UI changes; the check is a rendered view of the README itself in headless Playwright, which is the way a reader meets the change. No paid agent runs, so cost is 0.

### Scenarios

1. New reader opens the README
   - One-line spec: A first-time reader sees what factory is from the top of the README.
   - Steps:
     1. Render README.md in headless Playwright and screenshot the top of the page
     2. Confirm the board screenshot loads and sits near the intro
     3. Confirm the run-flow diagram renders with both operator approval points visible
2. Reader follows the quick start
   - One-line spec: The quick start shows what the operator will see at the approval steps.
   - Steps:
     1. Find the plan approval step and confirm the plan-review screenshot is shown there
     2. Find the result approval step and confirm the evidence-page screenshot is shown there
     3. Confirm all command blocks of the quick start are unchanged
3. Broken reference or diagram error
   - One-line spec: Bad image paths or invalid Mermaid are caught before merge.
   - Steps:
     1. Run the check that every README image path exists and has alt text
     2. Render each Mermaid block and confirm no syntax error is reported
     3. Check relative links in README still resolve

### Expected methods

- AC 1: observed
- AC 2: observed
- AC 3: observed
- AC 4: test
- AC 5: read

<!-- factory:end run 123 plan -->
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Session 6c46170c-e579-4e93-a5ab-d9b9aca87ff3:
Changed: Only README.md changed, and it is committed on the current branch. It now has three screenshots from docs/images/ (board.png near the top, plan-review.png in quick-start step 5, evidence-page.png in step 6) and two Mermaid diagrams. The run-flow diagram sits after the numbered run list. It shows plan, approve plan, implement, verify, review (by a different model), evidence, approve result and merge. Send-back arrows return to Plan and to Implement, and both approval points have an Abort edge to "Run ends". The parts diagram sits after the "factory is one background process" paragraph. It shows the Backlog.md project, factoryd (watcher, engine, web app on 127.0.0.1), Claude Code sessions in per-run worktrees, FACTORY_HOME, the factory command and the browser. I split one sentence in step 6 to fit the evidence screenshot; that is the only removed line.
Verified: Image and link check (saved as a check log): all 3 images have non-empty alt text and an existing file, all 9 relative docs/ links resolve, and both docs-index markers are still there. A README text diff shows no other removed lines. I rendered both Mermaid blocks with mermaid-cli and again inside a headless Playwright page of the README, with 0 syntax errors and 2 SVGs produced. All 3 images loaded in that page (naturalWidth 1440, 1440 and 1084). I looked at both diagram PNGs and the top-of-README screenshot. I did not read docs/workflow.md for the send-back target beyond grep lines 66-67 and 118-119, which show send-back at both approval points. I ran no repo tests or typecheck, since no code changed, and I did not run the screenshot script. I did not check that no docs page links the README images wrongly. Two things in the evidence differ from the plan. The first link check run failed because of a bug in my own sed, and the evidence-page image was missing at that point; I fixed both and reran, and the saved log is the passing rerun. The README top screenshot comes from `marked` plus mermaid loaded from a CDN, so it approximates how GitHub renders the page. The Mermaid labels are accurate to workflow.md, but I did not render the README on GitHub itself.
Left: Nothing required. A reviewer may want to look at how GitHub renders the tall run-flow diagram, because that was not checked. In the rendered page the board screenshot is wide and gets clipped at the page edge in my local preview, which uses a narrow 900px column. GitHub scales images to the page width.
Evidence: readme-links-and-images.log: command and exit code 0 for the image alt text and existence check, the relative link check, the docs-index marker count and the removed-line count.
mermaid-run-flow.png: rendered run-flow diagram, with both approval points, send-back arrows and abort edges.
mermaid-architecture.png: rendered parts diagram of factoryd, Backlog.md project, Claude Code sessions, FACTORY_HOME, CLI and browser.
readme-top-rendered.png: headless Playwright screenshot of the top of the rendered README, showing the intro and the board image loaded.

Fix round 2 (failed verify), session 6c46170c-e579-4e93-a5ab-d9b9aca87ff3:
Changed: I made one edit to README.md. The intro sentence now reads "plan, implement, verify, review and evidence", which matches the run-flow diagram and docs/workflow.md. I made no code or test change. The failing test, "re-syncs when config.yml changes" in packages/daemon/src/projects-sync.test.ts, is unrelated to the README change.
Verified: I reran that test file alone and it passed (exit 0). I then reran `pnpm -r test` and the whole suite passed (exit 0). The earlier failure was "condition not met in time". That test waits only 3 seconds for the config file watcher to fire, so it can time out when the full suite runs in parallel and the machine is busy. I did not weaken the test. I did not re-run the test suite after the intro-sentence edit, since it only touches README.md. I did not re-render the Mermaid diagrams this round.
Left: The test can fail again under heavy load because of its 3-second wait. Raising that timeout would make it more reliable, but that is outside this task, so I left it alone.
Evidence: round-2/projects-sync-test.log: the projects-sync test file run alone, exit 0.
round-2/pnpm-test.log: full `pnpm -r test` run, exit 0.
Verdicts:
- s40: addressed, The failure did not reproduce. It passes alone and in a full `pnpm -r test` run (exit 0). It is a timing-sensitive file-watcher wait in a daemon test, and this change only touches README.md. I changed no tests. I did not raise the 3-second wait.

Review of run 123 by opus: nothing blocks merging
The README change meets all five criteria: three images with alt text that exist, two Mermaid diagrams that render cleanly with the correct step names, and unchanged quick start commands and prerequisites. The review found only green issues: the architecture diagram shows a two-way edge between the watcher and the project where the engine does the writing, and nobody has checked the render on GitHub yet, which can only happen after the merge.

Evidence for run 123: 7 pass, 0 fail
The review found nothing that blocks merging after 1 automatic fix round.
Run page: http://127.0.0.1:4747/p/factory/t/TASK-143?run=123
<!-- SECTION:NOTES:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-23T03:36:46Z

---

executor: factory
run: 123
plan: waiting for approval

---

author: factory
created: 2026-12-23T03:48:55Z

---

executor: factory
run: 123
plan: approved by web
acceptance criteria proposed to add:
- README.md should show at least one screenshot from docs/images/ near the top, with alt text, that loads when the README is rendered
- README.md should contain a Mermaid diagram of one run (plan, operator approval, implement, verify, review, evidence, operator approval, merge) that renders without a syntax error and uses the step names of docs/workflow.md
- README.md should contain a Mermaid diagram of factory's parts (Backlog.md project, factoryd, Claude Code sessions in worktrees, web app, CLI, FACTORY_HOME) that renders without a syntax error
- Every image in README.md should use an existing repo-relative path and non-empty alt text
- README.md should keep its docs-index markers, prerequisites and quick start commands unchanged

---

author: factory
created: 2026-12-23T03:48:59Z

---

executor: factory 5479c7c-dirty
run: 123
starting: implement

---

author: factory
created: 2026-12-23T05:39:27Z

---

executor: factory
run: 123
merged: 72bc2da7aba46a2fad7b5f84a4efceebb6c39b23
branch: main
merge-time tests: passed

---
<!-- COMMENTS:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Merged by factory run 123 (branch factory/TASK-143-r1) into main as commit 72bc2da7aba46a2fad7b5f84a4efceebb6c39b23.

Round 1:
Changed: Only README.md changed, and it is committed on the current branch. It now has three screenshots from docs/images/ (board.png near the top, plan-review.png in quick-start step 5, evidence-page.png in step 6) and two Mermaid diagrams. The run-flow diagram sits after the numbered run list. It shows plan, approve plan, implement, verify, review (by a different model), evidence, approve result and merge. Send-back arrows return to Plan and to Implement, and both approval points have an Abort edge to "Run ends". The parts diagram sits after the "factory is one background process" paragraph. It shows the Backlog.md project, factoryd (watcher, engine, web app on 127.0.0.1), Claude Code sessions in per-run worktrees, FACTORY_HOME, the factory command and the browser. I split one sentence in step 6 to fit the evidence screenshot; that is the only removed line.
Verified: Image and link check (saved as a check log): all 3 images have non-empty alt text and an existing file, all 9 relative docs/ links resolve, and both docs-index markers are still there. A README text diff shows no other removed lines. I rendered both Mermaid blocks with mermaid-cli and again inside a headless Playwright page of the README, with 0 syntax errors and 2 SVGs produced. All 3 images loaded in that page (naturalWidth 1440, 1440 and 1084). I looked at both diagram PNGs and the top-of-README screenshot. I did not read docs/workflow.md for the send-back target beyond grep lines 66-67 and 118-119, which show send-back at both approval points. I ran no repo tests or typecheck, since no code changed, and I did not run the screenshot script. I did not check that no docs page links the README images wrongly. Two things in the evidence differ from the plan. The first link check run failed because of a bug in my own sed, and the evidence-page image was missing at that point; I fixed both and reran, and the saved log is the passing rerun. The README top screenshot comes from `marked` plus mermaid loaded from a CDN, so it approximates how GitHub renders the page. The Mermaid labels are accurate to workflow.md, but I did not render the README on GitHub itself.
Left: Nothing required. A reviewer may want to look at how GitHub renders the tall run-flow diagram, because that was not checked. In the rendered page the board screenshot is wide and gets clipped at the page edge in my local preview, which uses a narrow 900px column. GitHub scales images to the page width.

Round 2:
Changed: I made one edit to README.md. The intro sentence now reads "plan, implement, verify, review and evidence", which matches the run-flow diagram and docs/workflow.md. I made no code or test change. The failing test, "re-syncs when config.yml changes" in packages/daemon/src/projects-sync.test.ts, is unrelated to the README change.
Verified: I reran that test file alone and it passed (exit 0). I then reran `pnpm -r test` and the whole suite passed (exit 0). The earlier failure was "condition not met in time". That test waits only 3 seconds for the config file watcher to fire, so it can time out when the full suite runs in parallel and the machine is busy. I did not weaken the test. I did not re-run the test suite after the intro-sentence edit, since it only touches README.md. I did not re-render the Mermaid diagrams this round.
Left: The test can fail again under heavy load because of its 3-second wait. Raising that timeout would make it more reliable, but that is outside this task, so I left it alone.

Review: nothing blocked merging. The README change meets all five criteria: three images with alt text that exist, two Mermaid diagrams that render cleanly with the correct step names, and unchanged quick start commands and prerequisites. The review found only green issues: the architecture diagram shows a two-way edge between the watcher and the project where the engine does the writing, and nobody has checked the render on GitHub yet, which can only happen after the merge.

Merge-time tests passed (`pnpm -r test`); log: merge/attempt-2-tests.log in the run's evidence folder.
<!-- SECTION:FINAL_SUMMARY:END -->
