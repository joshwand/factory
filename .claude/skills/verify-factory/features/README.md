# Factory verification map

This directory is the maintained source for verifying the user-facing behavior of factoryd and its web app. Read the index, then use the matching feature file as the recipe. Keep it current with `/maintain-verification-skill`.

## Baseline preconditions

- Run `scripts/launch.sh` from the repo root and `scripts/doctor.sh` until it exits 0. The scratch instance is at `http://127.0.0.1:<port>` (the port is in this checkout's state file, printed by `scripts/state-path.sh`; never 4747).
- Scratch project `vf-demo` with six seed tasks, one per column: TASK-1 and TASK-2 in To Do (low and high priority), TASK-3 in Up Next, TASK-4 in In Progress, TASK-5 in Pending Review (has a description and two acceptance criteria), TASK-6 in Done. No task is assigned to `@factory`, so no agent run exists until a feature file says to create one. The project also carries a `CLAUDE.md` that gives verify its guidance (no app; check files with `cat`, `ls`, `git diff main...HEAD`).
- Never drive an instance this run did not start. Never run the `factory` CLI without the scratch `FACTORY_HOME`.

## Driving conventions

- Start each recipe from the baseline state unless its preconditions say otherwise. Agent runs change the project (new tasks, a factory branch, a worktree); after one, Cleanup and Launch again before the next recipe.
- Prefer ARIA roles and accessible names, then the existing class names listed in `../SKILL.md`. The web app has no `data-testid` attributes.
- Commands are literal. `S=.claude/skills/verify-factory/scripts`, run from the repo root.
- Crop screenshots to the changed area with `Page.shot(label, focus=...)` or `drive.py snap ... --focus SELECTOR` (repeatable). The full page is saved beside it as `-full.png` and every shot logs error-banner, console and request health.
- Save evidence to the evidence folder (`EVIDENCE_DIR` in the state file), never inside the scratch root.

## Proof and skip reporting

- Capture the user action and the resulting state: the cropped screenshot of the changed area, its full-page `-full.png` companion and the ARIA snapshot for the screen, the API response behind it, and the side effect (Backlog task file, `state.db` row, git branch).
- Record the feature file, the sub-feature ID and the entry point used with every artifact.
- When a precondition is missing (for example no agent run), report the failure with the attempted command. Do not report a skipped entry point as verified through a different one.

## Feature file contract

Each file has an H1, one paragraph describing the user-visible behavior, then exactly four H2s in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with Playwright`, `Gotchas`.

## Features

- [Board](./board.md): lanes, columns per status, sort modes, project filter, the Needs you strip.
- [Task page](./task-page.md): header, run summary, evidence panel, diff, task detail, steps and decisions.
- [Runs view](./runs-view.md): the table of runs with state, step, elapsed time and cost.
- [Answering an agent question](./agent-question-reply.md): the web reply form and `factory reply`.
- [Plan approval and the run to review](./plan-approval.md): approving a parked plan from the web app, the CLI or the API, and following one run to awaiting-human.
- [Abort, Retry and Resume on a blocked run](./abort-and-retry.md): the three buttons, `factory resume` and what they do to runs.
- [Browser sign-in persistence](./signin-persistence.md): `factory open`, the session cookie, and surviving a factoryd restart.
