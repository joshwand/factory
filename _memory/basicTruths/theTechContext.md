# Tech context

- Node 25.2.1 via asdf (`.tool-versions`). Agent shells need
  `export PATH="$HOME/.asdf/shims:$PATH"` before `node`, `pnpm`, `npx`, `backlog`.
- TypeScript, pnpm workspace, vitest.
- Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`) for sessions, using Claude
  Code's default CLI authentication.
- SQLite through the built-in `node:sqlite`.
- zod for config and agent-output validation.
- React + Vite for the web app; served as static files by factoryd.
- Backlog.md CLI 1.57.4 (global npm install under asdf).
- Browser verification through chrome-devtools MCP.

See the vsagent and Backlog.md reference notes in
[knowledgeBase/reference](../knowledgeBase/reference/).
