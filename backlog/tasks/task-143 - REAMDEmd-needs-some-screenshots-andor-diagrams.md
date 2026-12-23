---
id: TASK-143
title: REAMDE.md needs some screenshots and/or diagrams
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-23T03:35:00Z'
updated_date: '2026-12-23T03:48:58Z'
labels:
  - factory:claimed
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
to illustrate what the heck this project is. discuss
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 README.md should show at least one screenshot from docs/images/ near the top, with alt text, that loads when the README is rendered
- [ ] #2 README.md should contain a Mermaid diagram of one run (plan, operator approval, implement, verify, review, evidence, operator approval, merge) that renders without a syntax error and uses the step names of docs/workflow.md
- [ ] #3 README.md should contain a Mermaid diagram of factory's parts (Backlog.md project, factoryd, Claude Code sessions in worktrees, web app, CLI, FACTORY_HOME) that renders without a syntax error
- [ ] #4 Every image in README.md should use an existing repo-relative path and non-empty alt text
- [ ] #5 README.md should keep its docs-index markers, prerequisites and quick start commands unchanged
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
<!-- COMMENTS:END -->
