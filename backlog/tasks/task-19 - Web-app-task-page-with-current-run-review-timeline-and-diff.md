---
id: TASK-19
title: 'Web app: task page with current run review, timeline and diff'
status: In Progress
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-12-01T04:44:14Z'
labels:
  - m3
  - web
dependencies:
  - TASK-18
references:
  - _memory/knowledgeBase/designs/factory-design.md
priority: high
ordinal: 19000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The page where the user judges a run against their intent, one per task (design sections 8.2 and 9). Brought forward as part of the read-only slice so dogfood runs can be reviewed in the app; it renders whatever evidence a run has today (an evidence.md and its artifacts in the run's evidence folder), and TASK-29 adds the per-criterion structure later.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The page is per task (URL carries project and task ID): it shows the current run, lists earlier runs, and links each step to its session
- [ ] #2 It renders the run's evidence/evidence.md as markdown at the top, with links into its artifacts (text artifacts viewable in the app, images inline)
- [ ] #3 The file-by-file diff of the run branch against its base, rendered in the app
- [ ] #4 Task description and acceptance criteria, step timeline (session id, model, duration and cost per step) and decision history follow the diff
- [ ] #5 Verified in a browser against factory run 1 (TASK-38) with screenshots in notes
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
Approach
1. Daemon: GET /api/projects/:slug/tasks/:taskId gains a `detail` field (description, acceptance criteria, definition of done, references) read with the existing BacklogAdapter `task view --json` in the project's main checkout; on failure `detail` is null and `detailError` says why, so the page still renders. The task snapshot table has neither description nor criteria today.
2. Web: new TaskPage at /p/<slug>/t/<id> replacing the stub. The current run is the latest; `?run=<id>` shows an earlier one. Order: header (task, project, run state, cost), runs list, evidence.md, diff, task description and criteria, step timeline, decision history.
3. evidence.md rendered with marked and sanitized with DOMPurify (user decision 2026-11-30). Relative links and image sources are rewritten to /api/runs/<id>/evidence/<path>; images inline; text artifacts open in an in-app viewer (`?artifact=<path>`) as preformatted text; external links open in a new tab with rel=noopener. With no evidence.md the artifact list is shown instead.
4. Diff: /api/runs/:id/diff split per file, each file a collapsible section with added and removed lines coloured, file list with +/- counts at the top; large files start collapsed.
5. Live updates: refetch the task and the shown run on run and step messages for this task.

Verification plan (artifacts go to _memory/knowledgeBase/evidence/TASK-19/)
- AC1 per-task page, current run, earlier runs, step-to-session link: route parse/format unit tests; server render test with a fixture of 2 runs; browser screenshot of /p/factory/t/TASK-38.
- AC2 evidence.md rendered with artifact links: unit tests for link and image rewriting and for sanitizing (script tag, onerror attribute, javascript: link removed); screenshots of the evidence section and of a text artifact open in the viewer.
- AC3 file-by-file diff: unit test of the per-file split (added, deleted, renamed, binary file); screenshot of run 1's diff.
- AC4 description, criteria, timeline (session id, model, duration, cost), decisions: daemon route test for `detail` and `detailError`; render test; screenshot.
- AC5 browser check against run 1: Playwright screenshots against a factoryd built from the task branch (a second factoryd on a copied FACTORY_HOME and another port, so the running one is untouched).
- DoD1 systemArchitecture.md and repoStructure.md updated (Web app and HTTP API bullets).
- DoD2 design section 9 and open question 3 reconciled (session link form).
- DoD3 web and daemon tests while editing; full pnpm -r test, build and typecheck at the end, summary lines pasted.

Edge cases: task with no runs; run with no evidence folder; artifacts but no evidence.md; diff 409 (branch removed, as can happen after merge) shown as a message; evidence.md with raw HTML or script; links with ../ or absolute paths; binary files and renames in the diff; very large diff; unknown task id (404 message); an earlier run selected; a run still in progress (no evidence yet).
Nearby features to re-check: board card and Needs-you links into the task page, runs view, project filter on a task page, live event stream and its reconnect banner.

Decisions (user, 2026-11-30)
- Session link: each step shows its transcript as a file link (plus a copy-path button, because browsers block file:// links from an http page). factoryd finds the transcript by session id under the Claude Code projects folder (`<CLAUDE_CONFIG_DIR or ~/.claude>/projects/*/<session-id>.jsonl`), reading only; GET /api/runs/:id adds `transcriptPath` (or null) per step. An in-app session viewer is TASK-42.
- Description and criteria: the `detail` field on the task route, read through the backlog CLI per request.
- Built by subagents: wave 1 daemon API (Sonnet) and web evidence and diff components (Sonnet) in parallel; wave 2 the task page itself (Sonnet); then an independent review by a different model.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-11-30 decision (user): render evidence.md with marked, sanitized with DOMPurify (new web dependencies approved).
<!-- SECTION:NOTES:END -->
