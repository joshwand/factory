---
id: TASK-98.4
title: docs should have a hand-written CLI reference
status: Up Next
assignee:
  - '@factory'
created_date: '2026-12-11T14:26:12Z'
updated_date: '2026-12-21T06:53:33Z'
labels:
  - factory:claimed
dependencies:
  - TASK-98.1
parent_task_id: TASK-98
ordinal: 107000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The factory CLI needs user documentation. Written by hand (not auto-generated) (user decision).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 docs/cli.md documents every factory subcommand and option in packages/daemon/src/cli.ts with a usage line, what it does, and an example
- [ ] #2 Verification enumerates the commands and options from cli.ts and shows each appears in docs/cli.md, and runs each CLI example against a scratch FACTORY_HOME with output saved as evidence
<!-- AC:END -->

## Definition of Done
<!-- DOD:BEGIN -->
- [ ] #1 Review _memory/basicTruths/systemArchitecture.md and repoStructure.md against the delivered work; update them or record why no update is needed.
- [ ] #2 Reconcile _memory/knowledgeBase/designs/factory-design.md with any deviation, decision or newly resolved open question; note the update in the task or explain why none is needed.
- [ ] #3 The narrowest relevant tests pass, and the full pnpm -r test run passes once at the end; paste the summary line in the task notes.
<!-- DOD:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
## Run 97 verification plan

### Implementation plan

Docs-only change. Write from the source, and re-read each command module while writing.

1. **docs/cli.md** (new). Sources: packages/daemon/src/cli.ts (USAGE string and the `main` switch: start, stop, restart, open, reply, approve, resume, projects, worktrees, help) plus the per-command modules (detach.ts, restart.ts, open.ts, reply.ts, approve.ts, resume.ts, prune.ts, projects-config.ts, instance.ts).
   - A "Source of truth" note at the top naming the files. No generator.
   - Preamble: `factory` is the bin of @factory/daemon (`node packages/daemon/dist/cli.js` from a checkout). Every command reads `FACTORY_HOME` (default ~/.factory); warn that leaving it unset talks to the user's real instance. `help` or no command prints usage and exits 0; an unknown command exits 2; bad flags print a one-line error and exit 1 (confirm each by running it).
   - One section per command with a usage line, what it does, an options table, exit codes and an example with sample output: `start [--detach]`, `stop`, `restart [--now] [--wait-timeout <duration>]`, `open [--print]`, `reply <run-id> <text...>` (a lone `-` reads stdin), `approve <run-id> [--no-wait] [--wait-timeout <duration>]` (awaiting-plan versus awaiting-human), `resume <task-id> [--run N] [--project slug] [--turns N] [--minutes N] [--budget USD]`, `projects add|list|remove <path>`, `worktrees prune [--max-age <duration>]`, `help`.
   - A short note on duration syntax and defaults, read from the constants in prune.ts, restart.ts and approve.ts.
   - A table of which commands need a running factoryd (reply, approve, resume, restart, open, stop) and which work offline (projects, worktrees prune, help).
   - Examples that need a live run are marked, and show the real error text the CLI prints when no factoryd or run exists, captured by running them.
2. **README.md**: replace the sentence at line 207 ("There are no pages under `docs/` yet...") and put one link line for docs/cli.md between the `docs-index:start` and `docs-index:end` markers. Keep the markers, since other subtasks add lines there.
3. **Memory**: in _memory/basicTruths/repoStructure.md (lines ~76-77 say `docs/` does not exist) record that docs/cli.md exists and is hand-written from cli.ts. Check systemArchitecture.md for a CLI surface listing; add a pointer if there is one, otherwise record that no update is needed. Grep factory-design.md for "docs"/"documentation" and record the hand-written decision if there is a place for it, otherwise state in the final summary that no update is needed.
4. No source edits. Run the verification, save evidence, then run `pnpm -r test` once at the end and put the summary line in the final summary.

### Verification plan

### Approach
The change is documentation only, but the page describes a running CLI, so the checks run what it documents. I will use the verify-factory skill (.claude/skills/verify-factory/SKILL.md) for the scratch FACTORY_HOME and scratch daemon. No agent runs are needed, so live spend is $0, under the $2 allowance. I will confirm the user's real daemon on port 4747 is untouched before and after.

### Acceptance criteria
- **AC1 (cli.md covers every command and option):** a script in the evidence folder extracts the command names from the cli.ts USAGE string and `main` switch, and the option names from the parseArgs configs (detach, now, wait-timeout, print, no-wait, run, project, turns, minutes, budget, max-age, plus any others found). It greps docs/cli.md for each, and checks every command section has a usage line, a description and a fenced example. Output is saved. I will also read the page against cli.ts and the per-command modules for behavior, defaults and exit codes.
- **AC2 (amended: enumeration and runnable examples):** the AC1 script output is the enumeration evidence. A second script pulls each fenced example from docs/cli.md and runs it against a scratch FACTORY_HOME. Offline ones run directly (projects add/list/remove, worktrees prune, help, bad flags, unknown command). Daemon ones (start --detach, open --print, restart --now, stop) run against the scratch daemon. reply, approve and resume run with and without a daemon to capture the refusals. Stdout, stderr and exit code go into one transcript, and I compare each with the page's sample output. Any example that cannot run is listed with the reason. Then I run the skill's cleanup.

### Definition of done
- **DoD 1:** read the diffs of repoStructure.md and systemArchitecture.md, or the stated reason for no change.
- **DoD 2:** read the factory-design.md diff, or the stated reason for no update.
- **DoD 3:** run `pnpm --filter @factory/daemon test` as a sanity check, then `pnpm -r test` once at the end, and paste the summary line.

### Edge cases and nearby checks
- The README link resolves and the docs-index markers survive.
- `git status` shows only docs/, README.md and _memory/ changes.
- The page warns about an unset FACTORY_HOME, and every example I run uses a scratch one.

### Scenarios

1. Run offline CLI examples
   - One-line spec: A reader copies an offline example from docs/cli.md and gets the documented output.
   - Steps:
     1. Open docs/cli.md and find the projects add example
     2. Run it against a scratch FACTORY_HOME and compare output and exit code
     3. Run projects list and projects remove and compare
     4. Run worktrees prune and compare
2. Daemon-dependent commands with no daemon
   - One-line spec: Commands that need factoryd fail with the message the page quotes.
   - Steps:
     1. Run `factory reply 1 hi` against a scratch home with no daemon and confirm exit code and message match the page
     2. Run approve and resume the same way and compare
     3. Run stop and open --print with no daemon and compare
3. Bad invocations
   - One-line spec: Bad flags and unknown commands give the documented exit codes.
   - Steps:
     1. Run `factory restart --bogus` and confirm exit 1 with a one-line error
     2. Run `factory nosuchcommand` and confirm exit 2
     3. Run `factory help` and `factory` with no args and confirm exit 0 with usage
4. Daemon lifecycle commands
   - One-line spec: start, open, restart and stop behave as the page describes against a scratch daemon.
   - Steps:
     1. Run `factory start --detach` on the scratch home and compare output
     2. Run `factory open --print` and confirm the printed URL matches the documented form
     3. Run `factory restart --now` and compare output
     4. Run `factory stop` and confirm the daemon exits
5. README index
   - One-line spec: README links to docs/cli.md.
   - Steps:
     1. Open the Documentation section
     2. Confirm the link resolves to an existing file
     3. Confirm the docs-index markers remain

### Expected methods

- AC 1: test
- AC 2: observed
- DoD 1: read
- DoD 2: read
- DoD 3: test

<!-- factory:end run 97 plan -->
<!-- SECTION:PLAN:END -->

## Comments

<!-- COMMENTS:BEGIN -->
author: factory
created: 2026-12-15T20:44:16Z

---

executor: factory
run: 97
plan: waiting for approval

---

author: factory
created: 2026-12-21T06:12:33Z

---

executor: factory
run: 97
plan: sent back by web; revising to version 2
comment: replan

---

author: factory
created: 2026-12-21T06:13:09Z

---

executor: factory
run: 97
plan: waiting for approval

---

author: factory
created: 2026-12-21T06:49:23Z

---

executor: factory
run: 97
plan: sent back by web; revising to version 3
comment: task revised, replan

---

author: factory
created: 2026-12-21T06:49:51Z

---

executor: factory
run: 97
plan: waiting for approval

---

author: factory
created: 2026-12-21T06:53:31Z

---

executor: factory
run: 97
plan: approved by web
acceptance criteria proposed to amend:
- 2. Verification enumerates the commands and routes from the source and shows each appears in the pages, and runs each CLI example against a scratch FACTORY_HOME with output saved as evidence -> Verification enumerates the commands and options from cli.ts and shows each appears in docs/cli.md, and runs each CLI example against a scratch FACTORY_HOME with output saved as evidence

---
<!-- COMMENTS:END -->
