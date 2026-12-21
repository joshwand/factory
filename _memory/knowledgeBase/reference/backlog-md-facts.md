# Backlog.md facts relevant to factory

Gathered 2026-11-27. Installed version upgraded to 1.57.4 (global npm under asdf
nodejs 25.2.1). Upstream: github.com/MrLesk/Backlog.md.

## CLI surface

- `backlog task list --json` filters: `-s`, `--exclude-status`, `-a`,
  `--unassigned`, `-p`, `--ready`, `-l`, `--search`, `--sort`. Envelope:
  `{schemaVersion:1, kind:"task-list", tasks:[{id, title, status, type, priority,
  assignees[], labels, milestone, parentTaskId, ordinal, createdAt, updatedAt}]}`.
- `backlog task view <id> --json` returns one task including `path`.
- `backlog task list --json --watch` (1.52+) emits a full replacement list on each
  change, coalescing rapid edits. Local checkout only. 1.53 made it exit with its
  parent and dropped idle CPU to under 1%.
- `backlog task edit <id>`: `-s`, `-a` (replaces all; `""` clears), `--ordinal`,
  labels, `--plan`, `--notes`, `--append-notes`, `--final-summary`, `--comment`
  with `--comment-author`, `--ac/--check-ac/--dod/--check-dod`. `--ac <text>` adds one criterion (repeatable),
  `--remove-ac <n>` removes by 1-based index (repeatable; several in one call all refer to the numbers before the
  edit), `--acceptance-criteria <text>` (repeatable) replaces the whole list and keeps the check of any item whose trimmed text
  is unchanged, `--clear-ac` removes all. The replace flag cannot be combined with `--ac`, `--remove-ac`, `--check-ac` or `--uncheck-ac`.
  Definition of Done (probed on 1.57.4): `--dod <text>` adds (repeatable), `--remove-dod <n>` removes by 1-based number (several
  in one call refer to the numbers before the edit; combinable with `--dod` in one call; other items keep their checks). There is
  no replace-all flag and no `--clear-dod`, so an item cannot be reworded in place. `task create` copies the config's
  `definition_of_done` list into the new task's own file.
- `BACKLOG_CWD` (or `--cwd` for mcp) selects the project directory.
- No hook, event or webhook system exists; change detection means diffing
  snapshots.

## Files and config

- Folder is `backlog/` or `.backlog/` (or `backlog_directory`); config in
  `backlog.config.yml` or `<folder>/config.yml`.
- Statuses are per project: vsagent `To Do, Up Next, In Progress, Pending Review,
  Done`; Studio `To Do, Next Up, In Progress, Pending Review, Done`.
- Frontmatter: `id`, `title`, `status`, `assignee` (list of `@name`),
  `created_date`, `updated_date`, `labels`, `dependencies`, `parent_task_id`,
  `ordinal`, `priority`, `references`, `milestone`, `type`.
- Body sections use marker comments: `SECTION:DESCRIPTION`, `AC`, `DOD`,
  `SECTION:PLAN`, `SECTION:NOTES`, `SECTION:FINAL_SUMMARY`, `COMMENTS`.
- 1.56+ renames the task file when the title changes. Key on task ID.

## Concurrency and branches

- Per-task cross-process lock under `<git-common-dir>/backlog.md/locks` (shared by
  all worktrees), fallback `<folder>/.locks`. A colliding edit fails immediately
  with "TASK-X is being modified by another process"; the CLI exits non-zero. No
  retry is built in.
- With `check_active_branches`, the board reads committed task files from recent
  branches and shows the most progressed copy. Uncommitted edits in a worktree are
  invisible from the main checkout, and `task edit` and `--watch` use local scope.
- `auto_commit: true` makes each CLI edit a commit on the checked-out branch.

## Prior art: Taskwright

Third-party VS Code extension (github.com/ChronoVortex07/taskwright, installed
1.9.1): kanban over Backlog.md, one worktree per task under `.worktrees/<branch>`,
advisory claims that expire, MCP tools (`claim_task`, `request_merge`), a
manual-review merge gate. It builds prompts and never spawns agents. Its git hooks
in vsagent never run because `core.hooksPath` points at a missing directory.
