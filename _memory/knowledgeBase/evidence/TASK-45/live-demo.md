# TASK-45 live demonstration

Two factoryd instances ran side by side against the same throwaway project, each with
its own factory home, so the only difference between them is the build:

| | build | factory home | port |
|---|---|---|---|
| before | main at 83c026f | `/tmp/t45/home-before` | 4801 |
| after | fix commit fa1860b (branch `factory/TASK-45-r1`) | `/tmp/t45/home-after` | 4802 |

Both builds were made from fresh detached worktrees with `pnpm install` and `pnpm -r build`.
The user's own factoryd on port 4747 and `~/.factory` were not touched.

## Steps

1. Created a Backlog.md project at `/tmp/t45/projects/old-name` with one task (TASK-1
   "Sample task") and listed it in both homes' `config.yml`.
2. Started both daemons. Each synced and watched `old-name`.
3. With both running, renamed the folder to `new-name` and changed the path in both
   `config.yml` files, which is what the user did in the bug report. Both daemons logged
   `config.yml reloaded` and `projects synced {"watched":[".../new-name"]}`.
4. Restarted both daemons, so the result also holds after a restart.
5. Opened each web app with the URL from `factory open --print` and took screenshots,
   then queried the API directly.

## Board after the rename

Before the fix, the board shows both the configured `new-name` and the removed `old-name`:

![before](before-board.png)

After the fix, only `new-name` appears, and the project picker lists only `new-name`:

![after](after-board.png)

The red error on the `old-name` card in the before screenshot is left over from my first
start, when the asdf shim for `backlog` failed inside `/tmp`. I restarted both daemons
with a clean PATH before taking screenshots. The stale message stays because main keeps
the removed project's row and its last error, which is the bug.

## API

Full output in [api-before-after.txt](api-before-after.txt):

```
## before (factoryd version 83c026f)
$ GET /api/projects  (slug, enabled, watcher)
  new-name True running
  old-name False not-watched
$ GET /api/projects/old-name/tasks -> HTTP 200
$ GET /api/runs?project=old-name -> HTTP 200
$ GET /api/projects/new-name/tasks -> HTTP 200

## after (factoryd version fa1860b)
$ GET /api/projects  (slug, enabled, watcher)
  new-name True running
$ GET /api/projects/old-name/tasks -> HTTP 404
$ GET /api/runs?project=old-name -> HTTP 404
$ GET /api/projects/new-name/tasks -> HTTP 200
```

## Opening the removed project's URL

On the fixed build, `/p/old-name` shows "No project named old-name":

![after, old URL](after-old-project-url.png)

The page also shows the banner "Live updates stopped (the session may have expired after
a factoryd restart)". That banner is wrong, but the fix did not cause it: `/api/events?project=<slug>`
returns 404 for any unknown slug and the web app reads a closed stream as an expired
session. Main does the same for a made-up name:

![before, unknown URL](before-unknown-project-url.png)

## Tests

[tests-fa1860b.txt](tests-fa1860b.txt): on fa1860b, `pnpm -r typecheck` exits 0 and
`pnpm -r test` passes in all packages (web 150, core 194 with 2 skipped, daemon 108).

## Not shown

- Runs from a removed project in the unfiltered `/api/runs` list (the Runs page with
  "All projects"). The demo project had no runs, and the fix does not filter that route,
  as its implementation notes say.
- Re-adding the old path to config to bring the hidden row back.
