# Repo structure

pnpm workspace (`pnpm-workspace.yaml` globs `packages/*` only). ESM throughout.

- `tsconfig.base.json`: strict shared compiler options. `tsconfig.node.json`
  extends it with NodeNext resolution and Node types; core and daemon extend that.
- `packages/core` (`@factory/core`): config, backlog adapter, git/worktrees, store,
  engine, session runner, verifiers, evidence (planned). Builds with tsc to `dist/`.
  `tsconfig.typecheck.json` includes tests; the build config excludes them.
- `packages/daemon` (`@factory/daemon`): factoryd process, HTTP API and SSE,
  `factory` CLI (planned). Depends on core via `workspace:*`. Its
  `vitest.config.ts` aliases `@factory/core` to core's source, so daemon tests do
  not need core built first.
- `packages/web` (`@factory/web`): React + Vite app, Bundler module resolution.
  Tests render with `react-dom/server` (no jsdom yet).
- `spikes/`: throwaway experiments outside the workspace, each with its own
  package.json.
- `backlog/`: this project's own tasks (Backlog.md).
- `_memory/`: durable project context. `basicTruths/` first, designs and reference
  notes in `knowledgeBase/`, session handoffs in `currentState/`.

Root scripts: `pnpm build`, `pnpm test`, `pnpm typecheck` (each runs `pnpm -r`).
