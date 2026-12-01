---
id: TASK-19
title: 'Web app: task page with current run review, timeline and diff'
status: Done
assignee:
  - '@claude'
created_date: '2026-11-28T06:37:53Z'
updated_date: '2026-12-01T06:28:13Z'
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
- [x] #1 The page is per task (URL carries project and task ID): it shows the current run, lists earlier runs, and links each step to its session
- [x] #2 It renders the run's evidence/evidence.md as markdown at the top, with links into its artifacts (text artifacts viewable in the app, images inline)
- [x] #3 The file-by-file diff of the run branch against its base, rendered in the app
- [x] #4 Task description and acceptance criteria, step timeline (session id, model, duration and cost per step) and decision history follow the diff
- [x] #5 Verified in a browser against factory run 1 (TASK-38) with screenshots in notes
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [x] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [x] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [x] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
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
## How to review

- Branch `task-19` (15 commits, merge commit at the top is d86c1b2). Nothing is merged into main. The code is checked out in the worktree `.claude/worktrees/task-19`, already built.
- Diff: `git diff main...task-19` (35 files, about 3,000 lines added; most of it tests).
- To see the page yourself without disturbing the running factoryd: copy the home (`config.yml` with `webPort: 4748`, `sqlite3 ~/.factory/state.db ".backup <copy>/state.db"`, `runs/1`), then from the worktree run `FACTORY_HOME=<copy> node packages/daemon/dist/cli.js start` and open `http://127.0.0.1:4748/?token=<token from <copy>/factoryd.json>`, then `/p/factory/t/TASK-38`. After merging, restarting the main factoryd and `factory open` is enough.

## What changed for you

Clicking a task card now opens its task page at `/p/<project>/t/<task>`. From the top: the task header with a link back to the board; the run (state, outcome, branch, run time, cost) and, when there is more than one, a list of earlier runs (`?run=<id>` shows one); the run's `evidence.md` rendered as formatted markdown, followed by every evidence file; the diff against base, one collapsible section per file with a file list and +/- counts; the task description, acceptance criteria and definition of done read live from Backlog; the step timeline; and the decision history.

![Top of the task page for run 1](../../_memory/knowledgeBase/evidence/TASK-19/01-task-page-top.png)

The diff for run 1 lists the same 7 files and counts as its own evidence (106 insertions, 8 deletions):

![Diff section](../../_memory/knowledgeBase/evidence/TASK-19/03-diff.png)

Each step shows session id, model, start time, duration, turns, cost and exit. A step with a session shows a "transcript" file link and a "Copy path" button (your choice; browsers refuse to open `file://` links from an http page, so in practice the button is how you use it):

![Task detail, steps and decisions](../../_memory/knowledgeBase/evidence/TASK-19/04-detail-steps.png)

Text artifacts open inside the app without a page reload; images show inline; other files link to the raw file. A made-up artifact path shows "Not an evidence file" and fetches nothing.

![Artifact viewer](../../_memory/knowledgeBase/evidence/TASK-19/05-artifact-viewer.png)
![Invalid artifact path](../../_memory/knowledgeBase/evidence/TASK-19/08-invalid-artifact.png)

Unknown task and board-card navigation: [unknown task](../../_memory/knowledgeBase/evidence/TASK-19/06-unknown-task.png), [board card lands on the task page](../../_memory/knowledgeBase/evidence/TASK-19/07-board-link.png). Full page: [02-task-page-full.png](../../_memory/knowledgeBase/evidence/TASK-19/02-task-page-full.png).

The page refreshes itself while a run moves: the run, steps, evidence and diff reload when the run's state or latest step changes; the task details reload only when a run changes state, because each load runs the backlog CLI.

## Changes nobody asked for

- New dependencies in packages/web: `marked` 18.4 and `dompurify` 3.5 (approved), and `jsdom` 31 as a test-only dependency so the sanitizer can be unit-tested.
- API: the task route gains `detail` and `detailError`; the run route gains `transcriptPath` per step. factoryd reads `~/.claude/projects` (only directory listings and file stats) to find transcripts.
- Core: `diffRun` now always runs git with `-c core.quotepath=false`, `--no-ext-diff` and fixed `a/` `b/` prefixes, so your git settings cannot change the diff. The backlog exec function gained an optional timeout (SIGTERM, then SIGKILL after 2 s); only the task detail read uses it (10 s).
- The task page shows "Run time" (claim to last step end) instead of the runs view's ticking "Elapsed", which counts to now for a run waiting on you. The runs view and API are unchanged.
- Docs: systemArchitecture.md, repoStructure.md, and the design doc (section 9 sentence; open question 3 marked resolved).
- Filed TASK-42 (in-app session transcript viewer) at your request.

## Evidence per criterion

| # | Item | Result | How shown | Artifact |
|---|------|--------|-----------|----------|
| AC1 | Per-task page; current run; earlier runs; each step links to its session | Partly shown | Page and steps in the browser against run 1. Run 1 is TASK-38's only run, so the earlier-runs list was shown by render test only. The transcript link is present but Chrome blocks file links from the page; Copy path works | 01, 04, 07; `TaskParts.test.tsx` (runs list with current run marked) |
| AC2 | evidence.md rendered as markdown with links into artifacts; text in app; images inline | Shown, with gaps | Rendered evidence.md and the evidence file list in the browser; artifact viewer opened in-app. Run 1's evidence.md names artifacts as plain text and has no images, so link rewriting inside the markdown and inline images are shown by unit tests only | 01, 05, 08; `evidence.test.ts` (link, image, escape, hostile HTML cases) |
| AC3 | File-by-file diff against base in the app | Shown | Run 1's 7 files and counts match its evidence; parser tested on real git output (quoted names, renames, binary, mode and type changes) | 03; `diff.test.ts`, core `worktrees` tests |
| AC4 | Description and criteria, step timeline (session, model, duration, cost) and decisions after the diff | Shown | Browser against run 1; daemon tests for `detail` and `detailError` including the timeout | 04; `detail-transcript.test.ts` |
| AC5 | Verified in a browser against run 1 with screenshots | Shown | Two Playwright passes on a second factoryd from the branch (port 4748, copied home); screenshots retaken after the first fix round. The second fix round changed nothing visible for run 1 (failure notices, typechange diffs, timeout), so it was not reshot | 01 to 08 |
| DoD1 | Architecture and repo structure docs reviewed | Shown | Updated on the branch | `git diff main...task-19 -- _memory/basicTruths` |
| DoD2 | Design doc reconciled | Shown | Section 9 sentence on the session link; open question 3 resolved | `git diff main...task-19 -- _memory/knowledgeBase/designs` |
| DoD3 | Narrow tests while editing; full run at the end | Shown | On task-19 at d86c1b2: `pnpm -r test` gives web `Tests 117 passed (117)`, core `Tests 170 passed \| 2 skipped (172)`, daemon `Tests 85 passed (85)`; `pnpm -r build` and `pnpm -r typecheck` clean | terminal output |

## Deviations, judgment calls and open questions

1. The earlier-runs list has no screenshot because run 1 is TASK-38's only run. I can add a clearly labelled fake second run to the throwaway store copy and screenshot it, if you want it seen in the browser.
2. Live updates were not watched in the browser; that needs a real (paid) run. They are covered by unit tests of the reload keys. The first real run after merge will show them.
3. The transcript link does nothing in Chrome (file links are blocked from an http page). A token-protected route serving the transcript would make it clickable; that fits TASK-42.
4. To keep file names with a colon (`foo:bar.txt`) working as evidence links, the sanitizer blocks known dangerous URL schemes instead of allowing only DOMPurify's default list. Every link and image address is rewritten afterwards to either an http(s) URL or an address inside the run's evidence, and the second review tested hostile inputs against it.
5. One page agent ran a leftover `/tmp/edit1.py` from another session; it failed and changed nothing, and its branch had no unexpected changes.

## Independent review

Two review rounds by Opus (the code was written by Sonnet agents):

- Round 1: the diff parser merged files whose names git quotes and misread paths containing " b/" (confirmed on real git output): fixed by pairing diff blocks with the server's file list and fixing diffRun's flags. Forms, inline styles and media URLs survived the sanitizer: now forbidden. Evidence and diff did not refresh during a run: fixed. Every step message ran the backlog CLI with no timeout and scanned all transcript folders: task reload narrowed, 10 s timeout, transcript cache. Smaller items (failed refetch blanked the page, stale responses, re-render every second, full page reloads on artifact links, unvalidated `?artifact=`, huge collapsed diffs, mode-only changes): all fixed.
- Round 2: the timeout's SIGKILL left the real backlog binary running behind its Node launcher (confirmed): now SIGTERM, then SIGKILL after 2 s; a launcher-style test fails on the old code and passes now. Moving between task pages could show the previous task's run: page now resets per task. The legacy `background` attribute could load a remote image: `background` and `cite` removed. Type changes in the diff caused a mismatch warning: paired. Failed background refreshes were silent: notice added. The reviewer found no way to run script or navigate to a dangerous address from evidence.

## Diff summary

- Daemon (`packages/daemon/src/http/`): `api-routes.ts` task detail reader and `transcriptPath`; `transcripts.ts` transcript lookup with caches; `server.ts` options; `detail-transcript.test.ts`.
- Core: `git/worktrees.ts` diff flags plus tests; `backlog/exec.ts` and `adapter.ts` optional timeout plus `exec.test.ts`.
- Web libraries: `lib/evidence.ts` (render and sanitize), `lib/diff.ts` (parse and pair), `lib/api.ts` (structured errors, text fetch, task and run fetchers), `lib/route.ts` (`?run=`, `?artifact=`), `lib/useRoute.tsx` (in-app link handling), `lib/types.ts`, `lib/format.ts`; tests for each.
- Web components: `TaskPage.tsx`, `TaskParts.tsx`, `EvidencePanel.tsx`, `ArtifactViewer.tsx`, `DiffView.tsx`; `App.tsx` wiring (stub removed); `styles.css` sections; render tests.
- Docs: systemArchitecture.md, repoStructure.md, factory-design.md.

Decision 2026-11-30 (user): render evidence.md with marked, sanitized with DOMPurify (new web dependencies approved).

Approved by the user 2026-11-30 and merged into main as c433179 (no-ff). Earlier-runs list stays covered by the render test only (user: 2b). A clickable transcript through a token-protected route goes to TASK-42 (user: 3a). On main after merge: web Tests 117 passed (117); core Tests 170 passed | 2 skipped (172); daemon Tests 85 passed (85); build and typecheck clean.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Task page at /p/<project>/t/<task>: current run with earlier runs (?run=), evidence.md rendered with marked and DOMPurify plus an in-app text artifact viewer (?artifact=), file-by-file diff paired with the server's file list, live task description and criteria from Backlog, step timeline with transcript path and Copy path, and decision history, refreshing as the run moves. factoryd's task route gained detail/detailError (backlog CLI, 10 s timeout) and the run route a per-step transcriptPath (read-only lookup with caches); diffRun no longer depends on the user's git config. Built by Sonnet agents, two Opus review rounds with all findings fixed, browser-checked against run 1. Gaps accepted by the user: earlier-runs list and live updates covered by tests only; the file transcript link is blocked by browsers, so Copy path is the working route until TASK-42.
<!-- SECTION:FINAL_SUMMARY:END -->
