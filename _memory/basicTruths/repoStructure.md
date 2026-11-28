# Repo structure

Planned (design section 11); update as packages are created.

- `packages/core`: config, backlog adapter, git/worktrees, store, engine, session
  runner, verifiers, evidence.
- `packages/daemon`: factoryd process, HTTP API and SSE, `factory` CLI.
- `packages/web`: React + Vite web app.
- `backlog/`: this project's own tasks (Backlog.md).
- `_memory/`: durable project context. `basicTruths/` first, designs and reference
  notes in `knowledgeBase/`, session handoffs in `currentState/`.
