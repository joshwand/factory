---
name: update-docs
description: Find which pages under docs/ (and the README) a code change affects, check them against the code and update them. Use it when you change the CLI (packages/daemon/src/cli.ts and the command modules next to it), the HTTP routes (packages/daemon/src/http/), the config schemas (packages/core/src/config/), the engine's steps, states or constants (packages/core/src/engine/, packages/core/src/watcher/trigger.ts) or a web app page (anything under packages/web/src/: components/, App.tsx, styles.css, lib/), and when asked to "update the docs", "check the docs" or told the "docs are stale". Also tells you when to re-run the docs screenshot script.
---

# Update docs

The pages in `docs/` are written by hand and name the code they describe. They drift when the code changes. This skill says which page a change affects, how to check it, how to fix it and when the images need a refresh. It has no scripts and works the same from an interactive session or from factory's implement and verify steps.

Run every command from the repo root.

## 1. Find the affected pages

List the files the change touches (`git diff --name-only <base>...HEAD`, or `git status` for uncommitted work). Look each one up in this table. A file can match several rows.

| Source area | Docs it affects |
|---|---|
| CLI: `packages/daemon/src/cli.ts` (usage text and command switch), `reply.ts`, `resolve-conflicts.ts`, `approve.ts`, `resume.ts`, `restart.ts`, `open.ts`, `detach.ts`, `prune.ts`, `projects-config.ts`, `instance.ts`, `factoryd-client.ts` | `docs/cli.md`; the command list in `README.md`; the `USAGE` Source line in `docs/workflow.md`; `docs/troubleshooting.md` for stop, start and restart |
| HTTP routes: `packages/daemon/src/http/api-routes.ts` and the other files in `packages/daemon/src/http/` | No dedicated API page exists; do not invent one. Check the pages that mention `/api/` or name a route in a Source line: `docs/web-app.md`, `docs/workflow.md` (the `approve-plan`, `send-back`, `resolve-conflicts`, `abort`, `retry`, `resume` and `reply` routes) and `docs/troubleshooting.md` (the projects route). Also `docs/cli.md` for the CLI commands that call the route |
| Config schemas: `packages/core/src/config/schema.ts`, `project.ts`, `home.ts` | `docs/configuration.md` (guarded by `packages/core/src/config/docs.test.ts`); the Source lines in `docs/workflow.md` that name schema fields; the quick start in `README.md`; `docs/troubleshooting.md` for paths under the factory home |
| Engine steps, states and limits: `packages/core/src/engine/` (`engine.ts`, `constants.ts`, `plan.ts`, `review.ts`, `prepare.ts`, `target-branch.ts`, `feature-merge.ts`, `merge.ts`, `scheduling.ts`, `operator-question.ts`), `packages/core/src/watcher/trigger.ts` and `evaluate.ts`, `packages/core/src/guard/` | `docs/workflow.md` (each section ends with a Source line); `docs/troubleshooting.md` for block reasons and refusals |
| Web app pages: anything under `packages/web/src/` that changes what a page shows: `components/` (`Board`, `TaskPage`, `PlanReview`, `ReplyForm`, `ResolveConflictsAction`, `NeedsYou`, `ReviewActions`, `ApproveActions`, `BlockedActions`, `EvidencePanel`, `DiffView`, `RunsView` and the parts they use), `App.tsx` (navigation links), `styles.css`, and the `lib/` files that produce visible text or ordering (`status.ts` status pill labels, `format.ts`, `warnings.ts`, `kanban.ts`, `runs.ts`, `pageTitle.ts`). Data-fetching or typing-only `lib/` files (`api.ts`, `stream.ts`, `types.ts`) matter only if they change what is shown | `docs/web-app.md` and its images; screenshot refresh (section 4) |
| Daemon lifecycle, logging and state paths: `factoryd.ts`, `logger.ts`, `shutdown.ts`, `build-watcher.ts`, `detach.ts`, `instance.ts` | `docs/troubleshooting.md` |
| A new page under `docs/` | The index in `README.md` between the `docs-index:start` and `docs-index:end` markers, and the `docs/` entry in `_memory/basicTruths/repoStructure.md` |
| Screenshot script or fixture: `.claude/skills/verify-factory/scripts/screenshots.sh`, `.claude/skills/verify-factory/fixtures/docs/` | `docs/screenshots.md` |

If none of the changed files matches a row (for example `packages/core/src/store/`, tests only, or comments only), report "no docs page affected" with that reason and stop. Do not create a page or a section to have something to edit. A row is a starting point: a change inside a mapped file that cannot be seen by a reader (a refactor with the same behavior) may also need no edit, and you say so.

## 2. Check a page against the code

For each affected page:

1. Open the page. Find the code it names: the `Source:` or `Source of truth:` line under a section, a `Checked against:` line, or the file list at the top of `docs/cli.md`.
2. Open those files at the changed symbols (grep for the function, constant or option name).
3. Compare each statement the changed code can falsify: command names, options and flags, defaults, config field names and values, status and state names, button and label text, error and hold messages, route paths and body fields, file paths.
4. Write down each mismatch as page, line, what the page says, what the code says.

`docs/configuration.md` also has an automated check: `pnpm --filter @factory/core test` (the `docs.test.ts` file) fails when a schema field path is missing from the page or an example no longer parses.

## 3. Update a page

- Edit the prose by hand to match the code. Keep the page's voice and structure; change only what the code change falsified, and add a sentence or row for new behavior.
- If the change moved the described behavior to other files or symbols, update the page's Source or Checked against line.
- Never edit `docs/images/` by hand; section 4 regenerates them.
- Re-run the check for `docs/configuration.md` after editing it.

## 4. Refresh the screenshots

Run the screenshot script when the change alters what a page shows in the image table of `docs/screenshots.md` (components, labels, layout, styles or the data a page renders):

```
.claude/skills/verify-factory/scripts/screenshots.sh            # builds first
.claude/skills/verify-factory/scripts/screenshots.sh --no-build # when the build is current
```

It costs nothing (no agent runs), never touches `~/.factory` or port 4747, and replaces the images only after every page was photographed. Commit the regenerated `docs/images/` files with the change.

Do not run it for CLI, config, engine-only or route-only changes that leave the web pages looking the same.

It needs the Python package `playwright` with a chromium build (`python3 -c "import playwright"`). If that import fails or the script fails, do not skip silently: say in your report that the images were not refreshed, why, and which images (by file name) the change probably makes stale.

## 5. Using it from factory steps

- Implement step: after the code change, apply sections 1 to 4 when the diff touches a mapped area, edit the pages, run the configuration test if `docs/configuration.md` changed, and commit the doc edits with the code.
- Verify step: check mode only. Apply sections 1 and 2, make no edits, and report. If a screenshot refresh is needed, say so without running it.
- Interactive use: do the same as the implement step.

Report as a short list: pages checked, pages changed (or mismatches found, in check mode), pages not affected with the reason for each, and whether the screenshots were refreshed, need a refresh or were not needed.

The skill does not depend on who calls it, so a pre-release workflow can use it as is.
