# Factory for enterprise (planning draft)

Status: planning draft from the 2026-12-10 session. Nothing here is approved for
build. Sections marked "Open" need a decision from the user. The proof-of-concept
design is [factory-design.md](factory-design.md); this document covers what changes
when factory runs self-hosted for many teams, many repos and several task trackers.

## 1. Goal

One self-hosted factory deployment serves multiple teams. Each team works in its own
repos and keeps task state where it already lives: Backlog.md files in git, GitHub
Issues and Projects, Jira or Linear. Each project can adjust its workflow. The
deployment meets the security, audit and cost-control expectations of a company that
lets autonomous agents change its code.

The single-user local mode keeps working from the same codebase. The enterprise
version adds adapters and a deployment shape around the existing engine; it does not
fork it.

## 2. Decisions so far (user, 2026-12-10)

- Workflow flexibility starts as config toggles on the fixed pipeline (plan,
  implement, review, fix, verify, evidence, merge). A declarative workflow definition
  or plugins can come later if toggles stop being enough.
- Runners start as one central pool run by the factory deployment. Team-registered
  runners (like self-hosted CI runners) come later. A managed agent runtime such as
  Amazon Bedrock AgentCore should be evaluated as one runner backend (section 6).
- The first tracker adapter after Backlog.md is GitHub Issues and Projects.
- Factory should not be tied to Claude Code or the Claude Agent SDK. Inference must be
  pluggable: Bedrock API, OpenAI-compatible endpoints (LiteLLM, vLLM) and
  Anthropic-compatible endpoints (LiteLLM). A custom harness or one built on pi is on
  the table (section 7).
- Tenancy (user, 2026-12-11): one central control plane with teams as tenants, a
  central runner pool every team can use, and team-registered runners as an option
  for teams that need their own network or secrets. This balances implementation
  speed, team autonomy and the work of running runners: no team has to self-host
  anything to start (section 4).
- Every task-state read and write goes through a task-store adapter (user,
  2026-12-11). How a tracker persists state, including Backlog.md on a server, is
  that adapter's concern (section 9).
- Factory's own review page is the primary review surface, because approve, send
  back, plan approval, abort, retry and resume happen there (user, 2026-12-11). The
  PR mirrors it; PR-side actions are an option (section 10).
- PR-side actions: native GitHub reviews (approve, request changes) plus `@factory`
  comment commands from a fixed verb set (user, 2026-12-11; section 10).
- The harness question stays open (section 7).

## 3. Proof-of-concept assumptions that break

| Today | Why it breaks | Enterprise replacement |
|---|---|---|
| Sessions use the user's Claude subscription login; `ANTHROPIC_API_KEY` is stripped | Subscription login cannot serve many users, and Anthropic's terms require each end user or org to bring its own API key or cloud credentials | Pluggable inference with org-owned credentials (section 7) |
| Codex reviewer on the user's ChatGPT sign-in | Same problem, plus a second data processor to approve | Reviewer is any configured model on any configured endpoint |
| `bypassPermissions` in an unsandboxed worktree on the user's machine | The agent can reach everything the host account can | One sandbox per run with egress control (section 8) |
| Merge in a temporary worktree, fast-forward the main checkout | Enterprise base branches are protected and need PRs, reviews and checks | PR-based delivery through an SCM adapter (section 10) |
| Task status written by the backlog CLI into the main checkout | On a server, that means pushing commits to a protected base branch | Tracker adapter; Backlog.md writes need a decision (section 9) |
| SQLite, `~/.factory`, transcripts read from `~/.claude/projects` | Many workers on many hosts share no disk | Postgres, object storage, transcripts captured by the runner |
| MCP servers read from `~/.claude.json` and `.mcp.json` | No user home on a server; MCP credentials are org assets | Central MCP registry with per-project allow lists |
| `factory.yml` in the repo is the only policy | Anyone with commit access, the agent included, can loosen it | Layered policy: org, team, repo (section 12) |
| Localhost web app with a token | Many users, roles and teams | SSO, roles, per-team scoping (section 11) |
| Operator questions shown on the board | Nobody watches one board for a whole company | Routed notifications with escalation (section 15) |

## 4. Tenancy

Decided 2026-12-11: the middle path below. Every table carries a tenant (team) from the
first enterprise build. The central runner pool is the default, so team-registered
runners are an opt-in for teams whose code, secrets or network access cannot leave
their own infrastructure. The options as discussed:

**One deployment for the company, with teams as tenants inside it:**

- One place for org policy, audit, model credentials and cost reporting.
- Shared runner pools and fair scheduling across teams.
- Teams start using it without standing anything up.
- Costs: strong in-app isolation becomes mandatory (row-level scoping, per-team
  encryption keys for transcripts and evidence, no shared clone cache across teams
  without access checks).
- A bug or misconfiguration affects everyone, and upgrades need company-wide
  coordination.

**One deployment per team:**

- Isolation comes from infrastructure. A team's secrets, repos and transcripts never
  share a database with another team's.
- Each team upgrades on its own schedule.
- Costs: org policy, audit and spend reporting need a separate aggregation layer.
- Model rate limits are split or contended blindly.
- Every team needs someone to operate it.

**Middle path:** one control plane with tenants, plus team-registered runners (the
later runner option in section 2). Isolation of code, secrets and execution comes from
the team's own runners, while policy, audit and reporting stay central. If this is the
long-term shape, the data model should carry a tenant (team) on every row from the
start, even while there is only one central runner pool.

## 5. Architecture

**Control plane:**

- HTTP API, web app, scheduler, tracker and SCM adapters, policy evaluation and
  audit log. It is stateless apart from Postgres and object storage, so it can run
  as several replicas.
- Pollers and webhook consumers use leader election or Postgres advisory locks, so
  that one event produces one run.
- The run queue lives in Postgres (`SELECT ... FOR UPDATE SKIP LOCKED`), so no
  separate broker is needed at first.
- The engine's state machine stays the same. Steps become jobs leased to runners.
  Each lease has an expiry so that a dead runner's step is re-queued.

**Runners:**

- A runner pulls a step job, prepares a sandbox, runs the agent harness inside it,
  streams events and usage back, and uploads the transcript and evidence to object
  storage.
- Runners authenticate to the control plane with their own credentials and receive
  per-run, short-lived credentials for the repo, the tracker and the model endpoint.

**Storage:**

- Postgres: projects, tenants, tasks, runs, steps, decisions, the audit log and
  metrics.
- Object storage (S3, MinIO): transcripts, evidence, diffs and logs.
- A clone cache per runner pool, scoped so that a team's private repos are only
  available to that team's runs.

**Distributed failure handling:**

- Idempotent event handling, since webhooks are delivered more than once.
- Dedupe of a task that two pollers see at once.
- Cleanup of orphaned branches, PRs and sandboxes.
- Resume of a step on a different runner. A transcript must be restorable into a
  fresh sandbox, because fix rounds and operator replies resume the earlier session.

**Packaging:**

- A Helm chart for Kubernetes, and docker-compose for small installs.
- Air-gapped installs with mirrored images and private model endpoints.
- Database migrations run on upgrade, and the protocol between control plane and
  runners is versioned so the two can run different versions during a rollout.

**Local mode:** factoryd keeps its current shape: control plane and one runner in one
process, SQLite, local worktrees. The store, runner, tracker and SCM interfaces are
what let both modes share the engine.

## 6. Runner backends

A runner backend creates and destroys sandboxes. Candidates:

1. **Kubernetes pods in a sandboxed runtime class** (gVisor or Kata) with a network
   policy and an egress proxy. Portable, self-hostable, works on-prem and air-gapped.
   This is the default target.
2. **Firecracker microVMs** run directly by factory. Stronger isolation, more
   operations work.
3. **Amazon Bedrock AgentCore Runtime** (researched 2026-12-10 from AWS docs; details
   may change):
   - It has two compute types: microVMs (one per session, up to 8 h, up to 8 vCPU,
     32 GB memory and 32 GB disk, no Docker) and Instances (EC2 in the customer's
     account, sessions up to 14 days, persistent EBS, Docker-in-Docker in a
     privileged mode, VPC only).
   - VPC mode puts network interfaces in the customer's subnets, so egress control
     uses security groups and NAT. The docs show no general domain allowlist outside
     a "private-vpc containment" option, which is unverified.
   - Any model endpoint is reachable from inside the container.
   - Shell commands run through `InvokeAgentRuntimeCommand`, capped at 3600 s per
     command, and interactive shell connections are capped at 1 h.
   - Price at consumption rates: about $0.13 per vCPU-hour plus $0.017 per GB-hour
     on arm64. A 2 vCPU, 8 GB session for an hour costs about $0.39. Instances cost
     the EC2 rate plus a management fee.
   - Fit: it is AWS-only, with no on-prem or other-cloud option. That suits
     customers who are already on AWS and want a managed sandbox with VPC, IAM,
     CloudTrail and KMS. It cannot be the only backend for a self-hosted product.
   - Parts usable even when sandboxes run elsewhere:
     - Identity, as an OAuth broker and credential vault.
     - Gateway, as an MCP front for Jira and other tools.
     - Policy, as Cedar rules on tool calls. It was in preview at launch and its
       general availability is unverified.
     - Browser, as a remote verification browser. Reaching a dev server in another
       sandbox is unverified.

   Evaluate it behind the same runner-backend interface as option 1 rather than
   building factory around it.
4. **Team-registered runners** (later): a team runs the runner binary in its own
   infrastructure with its own secrets and network access, and the control plane
   sends that team's jobs to its runners.

The verify step needs more than the implement step: it runs a dev server and a
headless browser and may need test databases or services. Every backend has to
support Chromium in the sandbox, ephemeral sidecar services, and a preview URL the
human reviewer can open. Verify must never be able to reach production or shared
staging data.

## 7. Agent harness and inference

Today each step is a Claude Agent SDK `query()`. Factory uses these SDK features:

- Session resume across steps.
- PreToolUse hooks for the guard.
- An in-process MCP server for `ask_operator`.
- Structured output checked against zod schemas.
- Per-step MCP server selection.
- Cost and token reporting.
- Setting sources.
- Native transcripts that vsagent reads.

**Runner interface.** Widen the existing `SessionRunner` into a harness interface that
covers only what factory uses:

- Input: a step prompt, a tool set, a guard callback for each tool call, an
  operator-question tool, an output schema, a model reference and limits.
- Output: structured output, a session reference for resume, a usage record and an
  event stream.

**Harness options** (researched 2026-12-10):

- **Claude Agent SDK.**
  - Supports Anthropic API, Bedrock, Vertex and Foundry, plus any Anthropic-format
    gateway through `ANTHROPIC_BASE_URL`.
  - Anthropic does not support routing it to non-Claude models through a gateway.
  - Its terms forbid modifying the binary, require customer-owned credentials, and
    restrict use of the "Claude Code" name.
  - Good for Claude on any of those endpoints; not model-agnostic.
- **pi** (Mario Zechner; repo now `earendil-works/pi`, npm
  `@earendil-works/pi-coding-agent`, MIT, TypeScript, version 0.83, pre-1.0).
  - A unified model API with Bedrock and OpenAI-, Anthropic- and Google-format
    custom providers.
  - Extensions can intercept tool calls. Whether they can block a call is unverified.
  - An SDK and an RPC mode, and JSONL session trees with resume.
  - No MCP in core by design, no permission system (its docs say to run it in a
    container), and no structured output that we could confirm.
  - It renamed its repo and npm scope once already and auto-closes outside issues and
    PRs, so extending it through its extension API is safer than forking it.
- **Own minimal harness** on a provider library (pi's model API layer, the Vercel AI
  SDK, or LiteLLM as a gateway).
  - About the same work as wrapping pi, and factory owns the tool loop, guard points,
    structured output and transcript format.
  - Factory also owns the hard parts: edit-tool reliability, context compaction and
    prompt caching.
- **Others looked at:**
  - opencode: MIT, OpenAI-compatible and Bedrock providers.
  - OpenHands software-agent SDK: MIT, best built-in sandbox story.
  - Strands Agents from AWS: Apache-2.0, general framework with hooks, MCP and
    structured output, but no coding tools.
  - Codex CLI: Apache-2.0.
  - Details on these were partly unverified.

**Inference layer:**

- Model references in config name an endpoint and a model, for example
  `bedrock:anthropic.claude-...`, `openai-compat:litellm/gpt-...` or
  `anthropic-compat:litellm/claude-...`.
- Endpoint definitions and their credentials live in org config, so repos never hold
  keys.
- A LiteLLM gateway is optional. It gives central rate limiting, key management and
  spend tracking across teams, but one more hop.

**Risks to plan for:**

- Tool-call quality varies widely across models, especially open models on vLLM.
  Each supported model needs an eval run before teams can select it (section 16).
- Prompt caching works differently per provider, so cost and latency are not
  comparable across providers without measurement.
- Cost accounting needs factory's own price table per model, because provider usage
  fields differ and the Agent SDK's cost figure covers Claude only.
- Sessions are harness-specific: a step can only resume a session from the same
  harness.
- vsagent's ability to show factory sessions depends on the harness's transcript
  format. A server-side transcript viewer (TASK-42) becomes the main way to read
  transcripts.

**Open:** keep the Agent SDK as the default harness and add a second one, or move every
step to one harness of factory's own? The first is less work now. The second gives one
guard implementation, one transcript format and one cost model.

## 8. Sandbox and blast radius

- One sandbox per run. No host access, no container-engine socket, and CPU, memory,
  disk and wall-clock limits.
- Egress goes through an allowlist proxy: the model endpoint, package registries and
  the SCM host by default, plus per-project additions approved by a team admin.
- The guard stops depending on the harness: the sandbox, the egress proxy and
  post-step checks enforce the rules, and harness hooks become early warnings.
- Run credentials:
  - SCM credentials can push only the run branch of the run's repo.
  - Tracker credentials can comment on and transition only the run's task.
  - Model credentials are rate-limited per run.
- Changes to CI definitions (`.github/workflows`, build scripts that CI runs with
  secrets) need extra approval, because CI would run the agent's edits with real
  secrets.
- Scan factory's own outbound writes (commit messages, PR bodies, tracker comments,
  evidence, screenshots) for secrets and personal data before publishing them. The
  network allowlist does not cover these channels.
- New dependencies added by the agent need approval and a license and typosquatting
  check. The run records an SBOM diff.

## 9. Task trackers

Every task-state read and write goes through a task-store adapter; the engine never
calls a tracker's API or the backlog CLI directly. Local mode's existing Backlog.md
writer becomes the first adapter.

Task-store adapter interface:

- Watch for changes: webhooks with a polling fallback, since self-hosted installs
  are often unreachable from SaaS trackers.
- Read a task.
- Move a task between roles.
- Comment, record notes and link the PR.
- Map identities.

Today's `statusMap` becomes a role map. For each role, it gives the tracker action to
take:

- Backlog.md: set the status.
- GitHub Issues and Projects: set a Project field value or a label, and close the
  issue on done.
- Jira: run a workflow transition, which may need required fields and can fail
  validation.
- Linear: set a team-specific state.

Other tracker concerns:

- **Trigger:** today the trigger is an assignee plus the ready status. Every tracker
  needs an equivalent that only authorized requesters can fire (section 11).
- **Conflicting edits:** a human may edit or move a task during a run. The adapter
  reports this as an event, and the engine decides whether to pause, continue or ask.
- **Self-triggering:** factory's own writes must not re-trigger it. Today's own-change
  detection becomes harder with webhooks.
- **Repo mapping:** a tracker project can map to several repos, and a repo to several
  tracker projects. A task names its repo through a field, a label or a project
  default.
- **Cross-repo tasks** (an API and its client) are out of scope at first. They need
  linked runs and coordinated PRs.
- **API quotas** are shared across teams, so the adapter needs backoff and caching.

**Backlog.md on a server:** the Backlog.md adapter decides how its writes persist. On a
server they become commits, and the base branch is usually protected. The adapter
can support these strategies, chosen per project:

- (a) A branch-protection bypass for the factory app, limited to the backlog folder
  if the SCM allows it.
- (b) Task state on a dedicated branch.
- (c) Status changes go into the run's PR and become visible on merge. This changes
  Backlog.md's meaning of "In Progress".

## 10. Source control

- A GitHub App identity (installation tokens) first, then GitLab and Bitbucket
  adapters.
- Delivery by PR: factory opens the PR when the run reaches review, posts review
  findings and evidence links, and merges through the platform after the human
  approves. This works with branch protection, required checks, CODEOWNERS and merge
  queues.
- The org's CI results become a gate alongside the verify agent's test rerun.
- Signed commits when the org requires them. The requester is credited as co-author.
- The subtask feature-branch scheme (`feature/<parent-id>`) maps to a PR from each
  subtask into the feature branch, and one into base for the parent.
- An approval is tied to the head and base commits it was given on. If base moves and
  the sync step changes the diff, the approval expires.
- Factory's review page stays the main human surface (decided 2026-12-11). The PR
  mirrors it so that platform rules and outside reviewers work. This resolves open
  question 4 of the proof-of-concept design.

**PR-side actions.** Decided 2026-12-11 (user): native GitHub reviews plus `@factory`
comment commands from a fixed verb set. Free-form natural-language comments and
reactions are not supported for now. The options as discussed:

- **Native GitHub reviews.**
  - An "Approve" review from an authorized reviewer counts as factory's approve.
  - "Request changes" counts as send back. Its summary and inline comments become
    the send-back comment, keeping file and line positions (see TASK-37, inline
    review comments).
  - Reviewers already use these controls, and GitHub records them with identity.
  - Covers approve and send back only.
- **`@factory` comment commands.**
  - Covers every action, including answering an operator question in the thread.
  - Natural language needs an interpretation step. Factory replies with what it
    understood and acts after confirmation, or recognizes a small fixed verb set
    (`@factory approve`, `@factory abort`) and treats anything else as a send-back
    comment or a question reply.
  - Comment text is untrusted input. Anyone who can comment on the repo can write
    it, so factory acts only for commenters whose mapped identity holds the needed
    role, and comment text never reaches an agent as instructions without that
    check.
- **Labels.**
  - Adding a label needs the triage role, and labels show current state on the PR.
  - Good for coarse actions (pause, abort, retry).
  - Cannot carry a comment.
- **Reactions.**
  - Cheap, but GitHub sends no webhook for reactions, so factory would have to poll.
  - Too little information, and too easy to add by accident, for approve or abort.
  - Not recommended.

Whichever options are enabled, every PR-side action goes through the same
authorization check and audit record as the review page. A PR-side action that
conflicts with a review-page action on the same run is rejected.

## 11. Identity and authorization

- SSO through OIDC or SAML. SCIM for users and groups.
- Identity mapping between SSO user, SCM user and tracker user, kept by factory and
  seeded from SCIM and the SCM org.
- Roles per tenant and project: org admin, team admin, maintainer, requester,
  reviewer, viewer.
- **Confused deputy:** the factory app can write to many repos, but the person who
  assigned the task may not. Before a run starts, factory checks that the requester
  has write access to the target repo on the SCM platform, and records the requester
  on the run. A tracker edit by someone without that access does not start a run.
- Separation of duties is configurable per project:
  - Whether the requester may approve their own plan.
  - Whether they may approve the merge.
  - How many approvers a risky path needs.
  - Each decision is recorded with the approver's identity, in a form usable as
    SOC 2 change-management evidence.

## 12. Policy and guardrails

- Policy has three layers: org, then team, then repo.
  - A lower layer can tighten a setting but not loosen it.
  - Each setting declares how it merges: minimum budget wins, allowlists intersect,
    required gates add up.
- Factory reads repo policy (`factory.yml`) from the base branch only, never from the
  run branch.
- Each run stores a snapshot of the policy, prompts, harness version and model
  endpoints that governed it.
- Data classification per repo:
  - Allowed model endpoints, including none for repos that must never go to an LLM.
  - Whether transcripts may be kept.
  - Whether evidence may hold screenshots.
  - Customer contracts and regulated code (HIPAA, PCI, FedRAMP) set these values.
- Prompt injection: ticket text, repo files, web pages and dependency docs are all
  untrusted input. Prompts mark them as such. The sandbox, egress proxy and scoped
  credentials limit what an injected instruction can do.
- Runaway limits on top of budgets:
  - Files and lines changed.
  - Repeated failing tool calls.
  - Fix rounds and retries.
  - Wall-clock time.
- Kill switches at org, team and project level stop new runs and abort live ones.
  Revoking a run's credentials ends its access at once.
- Config toggles for workflow (section 2):
  - Plan step on or off, or skipped below a size estimate.
  - Review model and number of reviewers.
  - Extra approval gates by path pattern (CI files, auth code, migrations).
  - Required CI checks.
  - Verify on or off.
  - Merge strategy.
- A dry-run mode shows the effective policy for a project and what a change would
  alter.

## 13. Secrets

- Integration with a vault: HashiCorp Vault, AWS Secrets Manager, Azure Key Vault.
- `worktree.envAllow` and `copyFiles: [".env"]` become named secret references that a
  team admin grants to a project and step.
- Secrets are injected into the sandbox for the step that needs them, and are
  short-lived where the source allows.
- Transcripts, logs and evidence are scrubbed of known secret values before storage.

## 14. Audit, data handling and compliance

- An append-only audit log, with hash chaining or write-once storage so changes show.
  It records:
  - Who triggered a run, and who approved the plan and the merge.
  - Every tool call.
  - Model requests and responses, or their hashes where full storage is not allowed.
  - Policy snapshots and cost.
- Export to the org's security event log (SIEM).
- Retention policies per tenant and data class, plus legal hold.
- GDPR handling for personal data in tickets, transcripts and screenshots.
- Access to transcripts and evidence follows the repo's access.
- Backups of Postgres and object storage, with stated recovery point and recovery time
  targets.

## 15. Operating at scale

**Notifications:**

- Plan approvals, operator questions, review requests and blocked runs go to Slack,
  Teams or email with a deep link. Answering in Slack is a later option.
- Escalation when a question goes unanswered, and team queues so one person is not
  the bottleneck.

**Scheduling:**

- Fair share across teams, with priorities.
- Per-team and per-user budgets and run-rate limits.
- Approval of expected spend for large tasks before planning starts.
- Per-repo concurrency caps to protect CI and shared test infrastructure.

**Cost:** chargeback reports per team, project and user, from the existing per-step
metrics.

**Observability:**

- OpenTelemetry traces and metrics for runs, steps, queue depth and model latency.
- Alerts for stuck runs and failing adapters.

**Repo scale:**

- Clone caching and sparse checkout for monorepos.
- Build caches.
- Ephemeral databases and services for tests.
- Test accounts behind SSO for the app under test.

**Developer takeover:** a developer can check out the run branch and continue the
session locally. This needs a portable transcript from the chosen harness.

**Admin view:** all runs across teams, with pause, abort and reprioritize.

## 16. Quality and change management for factory itself

- Outcome metrics per team, project, prompt version and model:
  - Merge rate.
  - Send-back rate.
  - Revert rate.
  - Post-merge defects linked back to runs.
  - Human edits at review.
  - Cost per merged task.
- A regression eval suite (fixed tasks in fixed repos) that runs before a prompt,
  harness or model change rolls out, and before a new model is offered to teams.
- Staged rollout of factory versions and prompt versions by tenant, compared on the
  per-version metrics factory already records.
- Pinned harness and model versions in signed, scanned runner images, with a
  deprecation policy for models.

## 17. Suggested build order

1. **Foundations:**
   - Store interface with a Postgres implementation.
   - Object storage for transcripts and evidence.
   - Control plane and runner split, with one central pool on Kubernetes.
   - Harness interface and pluggable inference.
   - Tracker adapter interface, with Backlog.md and GitHub Issues and Projects.
   - SCM adapter for GitHub with PR delivery.
   - A tenant column on every row.
2. **Safety:**
   - Sandboxed runner pods with the egress proxy.
   - SSO and roles.
   - The requester write-access check.
   - Layered policy with snapshots.
   - Vault secrets.
   - Audit log.
   - Kill switches.
3. **Breadth:**
   - Jira and Linear adapters.
   - Notifications.
   - Budgets, quotas and chargeback.
   - Fair scheduling.
   - CI gates.
   - AgentCore runner backend evaluation.
4. **Scale and governance:**
   - Eval suite and staged rollout.
   - Data classification and retention.
   - High availability.
   - Team-registered runners.
   - Workflow definitions beyond toggles, if toggles prove too narrow.

Each step keeps local single-user mode working.

## 18. Open questions

1. Harness: Agent SDK as default plus a second harness, or one factory-owned harness
   for all steps (section 7).
2. Which persistence strategy the Backlog.md adapter uses by default on a server
   (section 9).
3. Which runner backend is the first non-Kubernetes target, if any (section 6).
4. The `@factory` verb set and how text after a verb is used (section 10).
