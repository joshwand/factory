# Board

The board shows each configured project as a lane with one column per Backlog status, cards for its tasks, a sort control, and a strip at the top for runs that wait on the human.

## Sub-features

- `board-columns` a column per status in Backlog order (To Do, Up Next, In Progress, Pending Review, Done), cards show id, title, priority and project.
- `board-sort` the Sort select orders cards within a column by Backlog order, Priority or Recently updated, and puts the choice in the URL (`?sort=`).
- `board-project` `/p/<slug>` shows one project; the Project select switches projects.
- `board-needs-you` the `Needs you (N)` strip lists runs in awaiting-human or blocked, with links to their task pages.
- `board-card-run` a card with an open run shows the run state, current step, run number and cost.
- `board-factory-chip` a purple `.chip-factory` `@factory` chip in the card head, after the priority chip, on every card whose assignees include `@factory` (exact match), with or without an open run.
- `board-done-limit` the Done column shows the 10 newest tasks and a show-more button.

## How to get to it (user POV)

- Open the URL printed by `factory open --print` (lands on `/`).
- Choose the `Board` link in the top bar from any page.
- Choose the project name in a task page's breadcrumbs.
- Open `/p/vf-demo` directly.

## Driving it with Playwright

Preconditions: baseline state (Launch and Doctor passed); no agent run.

- **Sign in and read the lane.** `$S/drive.py journey board`. Five `section.column` elements labelled To Do, Up Next, In Progress, Pending Review, Done; To Do holds `Seed: write the intro` then `Seed: plan the release`.
- **Sort.** The journey selects `Priority` in the select labelled `Sort`. The URL gains `sort=priority` and `Seed: plan the release` (high) moves above `Seed: write the intro`. Try `Recently updated` with `$S/drive.py snap "/?sort=updated" board-updated`.
- **Needs you absent.** With no waiting run, `get_by_label("Needs you")` has count 0 (checked by the journey).
- **Project pill.** Board cards carry no project pill; the Needs you strip and the Runs table keep it. Run `$S/seed-agent-task.sh blocked` (free, gives an open run on a card, a Needs you item and a Runs row), wait about 15 s, then `$S/drive.py journey project-pill`.
- **Needs you present.** Needs a run: follow `agent-question-reply.md` (question) or `abort-and-retry.md` (blocked), then `$S/drive.py snap / board-needs-you`. The region labelled `Needs you` shows `Needs you (1)`, the task id link, the project chip and the run state chip.
- **Side effects.** The journey compares `GET /api/projects/vf-demo/tasks` (6 tasks) with the six `backlog/tasks/*.md` files in the scratch project. Read them with `ls "$PROJECT/backlog/tasks"`.

## Gotchas

- Columns come from the project's Backlog `statuses`, not from `factory.yml`; a status with no task still has a column.
- The Needs you strip only appears while a run waits; it needs an agent run or a blocked run, which the baseline does not have.
- Sort `Recently updated` orders by Backlog's own updated or created date; do not assert an order among seed tasks created in the same run.
- A task created while the page is open appears after the watcher refreshes it (a few seconds); wait for the card instead of reloading.
- A card's `Assign to factory` button is invisible (opacity 0) until the pointer is over the card or focus is inside it: hover the card (Playwright `locator.hover()`) or Tab into it before screenshotting. It is absent for a Done card, a card with the @factory chip and a card with an open run. Clicking it makes the task @factory plus Up Next, which starts a run (agent spend): abort or stop at the plan step.
