# Runs view

The runs view lists every run across projects (or one project) in a table, active and waiting runs first.

## Sub-features

- `runs-table` columns Project, Task, State, Step, Elapsed, Cost; the task id links to the task page.
- `runs-empty` the text `No runs yet` when there are none.
- `runs-needs-you` a row waiting on the human has class `row-needs-you` and a needs-you state chip.
- `runs-project-filter` `/runs?project=<slug>` and the Project select limit the rows.

## How to get to it (user POV)

- Choose `Runs` in the top bar.
- Open `/runs` or `/runs?project=vf-demo` directly.

## Driving it with Playwright

Preconditions: baseline state for the empty view; an agent run for rows.

- **Empty.** `$S/drive.py journey runs` clicks the `Runs` link, expects URL `/runs`, the text `No runs yet`, and compares the row count with `GET /api/runs` (0 runs).
- **With rows.** Create a run with `$S/seed-agent-task.sh blocked` (free), wait about 15 s, then `$S/drive.py snap /runs runs-with-row`. One `table.runs tbody tr` with `TASK-7`, `run 1`, state chip `blocked`, step `prepare`, cost `$0.00`. Compare `$S/drive.py api /api/runs`. After the `blocked-run` journey (Retry, then Abort) the table has two rows, `run 2` then `run 1`, both `aborted`; this second shape was checked in the browser, the single `blocked` row was checked through the API only.
- **Filter.** `$S/drive.py snap "/runs?project=vf-demo" runs-filtered` shows the same rows; `?project=nope` shows `No runs yet` (checked). Snap files are named `<name>-01-<name>.png`, `.aria.txt` and `<name>.html`.
- **Link.** Click the task id in the row; the URL becomes `/p/vf-demo/t/TASK-7`.

## Gotchas

- The `runs` journey assumes no run exists; run it before seeding an agent task, or after a fresh Launch.
- Elapsed time for an active run ticks every second; do not assert exact values.
- `?project=` with an unknown slug filters to nothing; it does not show an error.
