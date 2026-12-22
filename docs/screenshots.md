# Refreshing the docs screenshots

The images in `docs/images/` are generated, not hand-captured. One command starts a scratch factoryd, loads recorded runs into it, photographs the pages of the web app that [the web app guide](web-app.md) shows and removes the scratch instance. It costs nothing: no agent runs.

## Prerequisites

- `pnpm install` and a built workspace (`pnpm build`; the script builds for you unless you pass `--no-build`).
- Python 3 with the `playwright` package and a chromium build: `pip install playwright` then `playwright install chromium`.
- `backlog` (the Backlog.md CLI), `sqlite3`, `lsof` and `git` on the `PATH`.

## Run it

From the repository root:

```bash
.claude/skills/verify-factory/scripts/screenshots.sh            # build, then refresh
.claude/skills/verify-factory/scripts/screenshots.sh --no-build # when the build is current
```

It writes these files to `docs/images/`, all at a 1440 pixel width (full-page height varies by page, the evidence image is cropped to the Evidence section):

| File | Page |
|---|---|
| `signed-out.png` | The app in a browser with no session cookie (the 401 banner) |
| `board.png` | Board with the Needs you strip |
| `task-page.png` | Whole task page of a run waiting for review |
| `plan-review.png` | Task page of a run waiting for plan approval |
| `operator-question.png` | Task page of a run asking the operator a question, with the reply form |
| `evidence-page.png` | Evidence section of a finished run |
| `diff.png` | Diff section of the same run |
| `review-actions.png` | Approve (at its confirm step) and Send back (comment box open); neither is pressed |
| `runs.png` | Runs view |
| `blocked-run.png` | Task page of a blocked run with Abort and Retry |

The images are only replaced after every page was photographed, so a failed run leaves the old ones in place. Two runs in a row give identical files: the fixture's timestamps are fixed and the browser clock is fixed to just after the recording.

The script never touches `~/.factory` or the factoryd on port 4747. It refuses an exported `FACTORY_HOME` of `~/.factory` and a `FACTORY_PORT` of 4747, and it cleans up its scratch instance (home, project, daemon) even when it fails. Logs from the run are kept in a temp folder whose path it prints.

## Where the data comes from

The runs are in `.claude/skills/verify-factory/fixtures/docs/`: store rows (`rows.json`), the evidence files, and the scratch project with its git branches (`project.tar.gz`). They were recorded from real runs, and `SOURCES.md` in that folder names the run each part came from, with model and cost. The loader is `packages/daemon/src/fixture.ts`; it inserts the rows while no daemon is running, so the engine never starts an agent for them.

## Recording a new fixture

Do this when the run data itself should change (for example a new report format), not after a UI change. It runs real Haiku agents and costs about 0.5 to 0.8 dollars:

```bash
rm -rf .claude/skills/verify-factory/fixtures/docs
.claude/skills/verify-factory/scripts/record-fixture.sh
```

It launches a scratch factoryd, seeds four tasks (a plain task taken to review, a task that asks a question, a task left at plan review, a task whose worktree setup fails), exports the rows and files with machine paths replaced by placeholders, and refuses to write a fixture that still contains a machine path. Check the new `SOURCES.md`, run `screenshots.sh`, and commit the fixture folder and the images.
