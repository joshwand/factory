# Task state

## Current goal
Bootstrap factory: research, plan, memory and backlog done; implementation next.

## Current mode
PLAN complete; ACT next (m1 tasks).

## Current status
- Research done (vsagent integration, workflow conventions, Backlog.md). Findings in
  `_memory/knowledgeBase/reference/`.
- Design written: `_memory/knowledgeBase/designs/factory-design.md`.
- Backlog initialized (statuses To Do, Up Next, In Progress, Pending Review, Done),
  tasks created for m1 to m4.
- Backlog.md upgraded globally from 1.50.1 to 1.57.4.
- Sonnet adversarial review applied: tasks split (TASK-10 into 10/26/27, TASK-7 guardrails into 25, TASK-15 dev server into 28, TASK-19 into 19/29, TASK-20 engine side into 31), new TASK-30 (sync with base), dependency fixes, design sections 4-9 updated.
- Decided 2026-11-28: merge in a temporary worktree of base, main checkout stays on main; setting sources project+user for now; do not start implementation until the user says so.
- Studio rename pending: script /tmp/factory-bootstrap/rename_studio.py (dry run by default, --apply to run) moves misc/comfyui-minimax-i2v-auto-prompt-hearmeman to _code/drama-studio and rewrites Claude Code storage. Blocked until the user stops the vsagent sessions and VS Code window using that folder.
- auto_commit allowed with warning; off-base main checkout pauses new runs and holds backlog writes (design section 5).
- Still open: concurrency limits.

## Next steps
1. Scaffold the pnpm workspace (first m1 task).
2. Run the vsagent/SDK spike and update the design.
