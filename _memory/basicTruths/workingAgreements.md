# Working agreements

Rules for agents working on this repo by hand (not factory runs). Added by the user
2026-11-29, revised 2026-11-30 to follow design section 8
(`_memory/knowledgeBase/designs/factory-design.md`), which describes how factory
itself checks work and presents it to the user. Hand-run tasks follow the same
loop, so the user reviews them the way they will review factory runs.

Build with subagents, always (user, 2026-11-30): the main session plans, briefs,
reviews and merges; implementation, browser checks, docs and reviews run as
background subagents in their own worktrees.

## 1. Before coding: a verification plan

Write a verification plan into the task's Implementation Plan field (`backlog task
edit --plan`) before any code is written (design 8.1). For each acceptance
criterion and Definition of Done item it says how the result will be shown and
what artifact will show it (test name, screenshot, short recording, terminal
output). It also lists the edge cases the task implies and the nearby features to
re-check. If the plan needs a product, architecture or workflow decision, ask the
user before coding.

## 2. Work stays on a branch until the user approves

Do the work on a task branch (`task-<n>` or an agent worktree branch), never on
main. Agents' branches may be merged into the task branch. Main gets the merge only
after the user approves the review in section 4; the merge is `git merge --no-ff`
of the task branch. If the user sends the work back with comments, fix it on the
same branch and add a "Response to review" part to the review section saying what
changed for each comment.

Status: `In Progress` while working, `Pending Review` when the review section is
ready, `Done` after the user approves and the merge is on main.

## 3. Checking the work

Before asking for review, check the work for the four things in design 8.1:
completeness (every criterion and DoD item), edge cases, no regressions near the
change, and the repo's standing rules (CLAUDE.md, this file, the DoD). A claim
that something works is never enough on its own; each result cites an artifact.
Run an independent review by a different model on the diff and act on its
findings before asking the user.

For anything with a UI, exercise the real app and capture screenshots, and a short
recording when the behavior happens over time (live updates, a sequence of
steps). Captions on the recording say what is happening.

## 4. The review section in the task

The review is the task's Implementation Notes, written with `backlog task edit
--notes` (replace, so it reads as one document, not a log). It is for the user to
read in a few minutes and decide. Order (design 8.2 and section 9):

1. **How to review**: branch, commits and whether anything is merged; the exact
   commands to see the diff and to run the change (for example `factory open`).
2. **What changed for you**: the change from the user's point of view, with
   screenshots and recordings inline next to the point they show.
3. **Significant changes**: changes a reviewer should know about before reading
   the diff, whether the task asked for them or not: refactors, new dependencies,
   schema, config or API changes, deleted code, docs.
4. **Evidence per criterion**: a table with one row per acceptance criterion and
   DoD item, by number and with its text: result (shown / partly shown / not
   verified), how it was shown, and the artifact (test name, screenshot,
   recording, output excerpt).
5. **Deviations, judgment calls and open questions**, numbered so the user can
   answer by number.
6. **Independent review**: who reviewed, each finding and what was done about it.
7. **Diff summary**: files changed, grouped by area, with a line each on why.

Write it in plain English. Expand every abbreviation the first time it appears.

Artifacts go in `_memory/knowledgeBase/evidence/<TASK-ID>/` and are committed on
main, together with the task's review notes, because the task file lives on main
and its images must load there; only code waits on the task branch. The notes link them with paths relative to the task file
(`../../_memory/knowledgeBase/evidence/<TASK-ID>/<file>`), so images show inline
in a markdown preview. Use PNG for screenshots, GIF for a short recording that
should play inline, and MP4 for anything longer. Notes never contain absolute or
home paths.

The chat reply comes after the review section exists. It summarizes in a few lines
and points to the task; it is not the record. Leave acceptance criteria unchecked
for the user unless they say otherwise. Read `backlog instructions
task-finalization` as soon as the work looks complete.

## 5. Naming runs

When talking to the user about a factory run, name it by task and run number, such as
"TASK-72.1 run 1" (the same number as the run branch `factory/TASK-72.1-r1`). Never use
the run's database id alone (`runs.id`, the number in `/api/runs/<id>`): the web app
does not show it (user, 2026-12-06).
