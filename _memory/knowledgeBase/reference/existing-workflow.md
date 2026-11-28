# The manual workflow factory automates

Source: `../vsagent/AGENTS.md`, vsagent task notes, and Studio (hearmeman) sessions
from 2026-11. Factory's workflow (design section 6) is the automated form of this.

1. **Claim**: `backlog task edit TASK-N --status "In Progress" -a @claude
   --comment "executor: ...\nsession: <id>\nstarting: <one line>"`. Never guess a
   session id; write `unavailable`.
2. **Implement** in a worktree, never in the main checkout. Briefs have one
   deliverable, about 40 tool calls, partitioned by file. Commit at each verified
   checkpoint; append notes `[<session-id>] what changed / verified / left`.
   Narrowest test in the edit loop, full suite once at the end.
3. **Adversarial review** by a different model; findings and fix commits recorded
   in notes.
4. **Orchestrator verification**: rerun build and tests directly; never relay an
   agent's claim; audit any drop in test count.
5. **Evidence** embedded in task notes before Pending Review (Studio keeps it in
   `backlog/evidence/<date>-<run>/`; vsagent in `docs/verify-evidence/<task>/`).
6. **Pending Review** is the human gate: merged or mergeable, live or human check
   outstanding. No merge to main until a human reviews the evidence (Studio).
7. **Merge** with merge commits, never squash; record merge SHAs in notes; remove
   the worktree and branch.
8. **Memory reconciliation** on main: architecture and design docs checked against
   what was merged (vsagent's definition of done).
9. **Done** with all ACs and DoD ticked and a final summary carrying the session id.

## vsagent verify-cloud (evidence pipeline to model on)

`pnpm verify-cloud --checklist FILE --task TASK-ID` (`scripts/verify-cloud/`):
builds the VSIX, starts an E2B desktop sandbox, records video, runs a `claude -p`
driver whose only tools are screenshot/click/type MCP tools. The driver returns
`{"items":[{index, status, evidence: <screenshot>, note}]}`; an item with no valid
screenshot citation becomes fail. Output in `.verify-runs/<ts>-<pid>/`:
`report.json`, `evidence.md`, screenshots, `session.mp4`, logs.
`writeEvidence()` (`scripts/verify-cloud/evidence.mjs`) copies cited screenshots to
`docs/verify-evidence/<task>/<run>/` and appends the markdown to the task notes
with relative links. The MP4 is never committed.
