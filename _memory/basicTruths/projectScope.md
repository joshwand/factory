# Project scope

[The factory design](../knowledgeBase/designs/factory-design.md) defines the
architecture and workflow. Backlog is the execution and status source of truth.

**Decisions from the 2026-11-27 planning session:**

- Factory runs Agent SDK sessions itself, one `query()` per step, closed at step
  end, behind a `SessionRunner` interface so a vsagent-daemon runner can be added.
- Multi-project: one factoryd serves every configured project. A task's identity
  is project plus task ID everywhere (store, URLs, CLI, UI); every view spans all
  projects and can be filtered to one (user, 2026-11-28).
- The reviewer runs on a different model family through a Codex CLI runner
  (user, 2026-11-28). A provider-agnostic runner protocol (ACP, AHP or vsagent's
  JSON-RPC) is open.
- Trigger: assignee `@factory` plus the project's "ready" status.
- Agents run with `bypassPermissions` inside their worktree.
- On human Approve, factory merges into the base branch itself (`--no-ff`), building
  the merge in a temporary worktree of base and fast-forwarding the main checkout
  only when it is clean and on base. The main checkout stays on main: factory never
  switches it and warns when it is on another branch.
- Verification checks the agent's work (completeness, edge cases, no regressions,
  standing repo rules) and then presents the full scope of the change to the human,
  with evidence, so they can check it matches their intent and send it back with
  comments. The human review and correction loop is a core process factory must
  support (user, 2026-11-28; design section 8). There are no fixed command
  verifiers: the implementer runs the checks, and the verify step's agent
  proves the task's requirements, checks for regressions and working-agreement
  breaks, and packages the proof as evidence. How it exercises the app is the
  repo's own guidance (a verification skill or CLAUDE.md), not factory's. vsagent needs its cloud desktop
  verify; Studio is a webapp that can be verified locally. The implementer writes a verification plan before coding
  that covers every acceptance criterion and DoD item.
- Any agent step can stop and ask the operator a question; the run waits for the
  human and the reply resumes the same session (user, 2026-11-28).
- Prefer guidance in step prompts over schemas, steps and workflow states; add
  structure only where an agent failure has actually been seen (user,
  2026-11-28).
- Pilot project: Studio (`../drama-studio`, moved from `../misc/`
  and renamed from `comfyui-minimax-i2v-auto-prompt-hearmeman` on 2026-11-28).
- Sessions load `project` and `user` setting sources for now.
- Per-run budgets are enforced; cost and time tracking are first-class.
- `auto_commit: true` in a managed project is allowed with a warning. While a main
  checkout is off main, factory pauses new runs and holds backlog writes for it.
- Every run starts with a plan step; the operator approves the plan before claim
  moves the task to In Progress, and moving the task to In Progress by hand while
  the plan waits counts as approval. Implement starts fresh from the approved
  plan's context list (decision-1, user, 2026-12-03; TASK-71 and its subtasks).
- Subtask runs target `feature/<parent-id>` (built in TASK-72.1; the parent's own feature merge run in TASK-72.2). Design: subtasks of a parent run on `feature/<parent-id>`; the parent's own run merges
  the feature into main once every subtask is Done. An opt-out label on the parent
  (configurable, default `no-feature-branch`) keeps its subtasks on main (decision-2,
  user, 2026-12-05; TASK-72).
- Concurrency limits: configurable globally (default 3 runs in flight) and per project
  (default 1); built in TASK-23 (user, 2026-12-05). Until then factoryd runs one run at a
  time across all projects.

**Assumption: human design work comes first** (user, 2026-12-13). Factory work is
preceded and supplemented by human design work. The user writes the requirements and
designs, mostly in interactive AI sessions in the target repo. Maintainability and
architecture are concerns of the person maintaining the repo, and they are recorded in
the repo's own knowledge and design documents. Factory checks a change against those
requirements and the repo's standing rules. It does not judge maintainability on its
own terms.

**Hard constraints:**

- Never write anything Claude Code owns under `~/.claude` or `~/.claude.json`.
  Factory state lives in `~/.factory` (`FACTORY_HOME` override).
- Only factory writes task files of tasks it runs, always in the project's main
  checkout and only through the `backlog` CLI. Agents never edit task files.
- Factory never holds an idle Claude session open (avoids two drivers when the user
  resumes a session from vsagent).
- Factory never treats a bare claim of passing tests as verification. The
  implementer saves the output of the checks it ran as evidence, and the verify
  agent reruns the test suite as a backstop hard check (user, 2026-11-28).
- Factory does not change a managed project's config or git settings without the
  user's approval.

**Out of scope for the proof of concept:** multi-user access, remote hosting,
GitHub PRs, Codex sessions, automatic task creation. Planning a handed-over
task is in scope since decision-1 (2026-12-03).
