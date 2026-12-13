// Builds the run history mockup (mockup.html) from runs exported with export-run.sh.
// Usage: node build-mockup.mjs <run id>[@<epoch ms>] ... > mockup.html  (an @time replays the run as it stood then)
import { readFileSync } from "node:fs";
import { marked } from "../../../../packages/web/node_modules/marked/lib/marked.esm.js";

const STYLESHEET = "../../../../packages/web/src/styles.css";
const MAX_FIX_ROUNDS = 2; // review.maxFixRounds default in packages/core/src/config/schema.ts
const PLUMBING_ROLES = ["worktree", "prepare", "claim", "base-sync", "sync", "evidence", "merge"];
const SUBSCRIPTION_AUTH_SOURCES = ["none"];
const ONE_LINE_MAX = 220;
const SAME_INSTANT_MS = 5;

/** What can start a round. `actor` says whether a person or factory itself started it. */
const SOURCE = {
  first: { chip: "first run", cls: "src-first", actor: "auto" },
  review: { chip: "review blocked", cls: "src-review", actor: "auto" },
  human: { chip: "sent back", cls: "src-human", actor: "you" },
  conflict: { chip: "merge conflict", cls: "src-conflict", actor: "auto" },
  verify: { chip: "tests failed", cls: "src-verify", actor: "auto" },
};
/** Every status the pill can show, with its tone. The detail line is a template filled from stored fields. */
const STATUS = {
  queued: { tone: "idle", label: "Queued" },
  working: { tone: "active", label: "Working" },
  "awaiting-plan": { tone: "you", label: "Plan ready for you" },
  question: { tone: "you", label: "Question for you" },
  "merge-refused": { tone: "you", label: "Merge refused" },
  "review-blocks": { tone: "you", label: "Review blocks, your call" },
  ready: { tone: "you", label: "Ready for your review" },
  blocked: { tone: "bad", label: "Blocked" },
  aborted: { tone: "dead", label: "Aborted" },
  merged: { tone: "ok", label: "Merged" },
};
/** Statuses where the history opens by default: the history explains a run that is still going or stuck. Otherwise it folds into one line so the thing to review comes first. */
const HISTORY_OPEN_FOR = ["working", "blocked"];
/** What a round is for, from the role it started at (round 1 has no start event). */
const ROUND_PURPOSE = { none: "build", fix: "fix", verify: "recheck" };
const ACTOR_LABEL = { auto: "Automatic", you: "You" };
const actorTag = (actor) => `<span class="actor actor-${actor}">${ACTOR_LABEL[actor]}</span>`;

const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function dur(ms) {
  const t = Math.max(0, Math.floor(ms / 1000));
  const s = t % 60, m = Math.floor(t / 60) % 60, h = Math.floor(t / 3600);
  const pad = (n) => String(n).padStart(2, "0");
  if (h > 0) return `${h}h ${pad(m)}m`;
  if (m > 0) return `${m}m ${pad(s)}s`;
  return `${s}s`;
}
const usd = (n) => `$${n.toFixed(2)}`;
const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const day = (ms) => new Date(ms).toLocaleDateString([], { month: "short", day: "numeric" });
const when = (ms) => `${day(ms)}, ${clock(ms)}`;
const clip = (s, n) => (s.length > n ? `${s.slice(0, n).replace(/\s+\S*$/, "")}...` : s);
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
const stepMs = (s) => s.durationMs ?? (s.startedAt && s.endedAt ? s.endedAt - s.startedAt : 0);

/** Loads an exported run; with asOf, replays it as it stood at that moment (steps not started yet and later events are left out). */
function load(id, asOf) {
  const d = JSON.parse(readFileSync(new URL(`./run-${id}.json`, import.meta.url), "utf8"));
  d.events = d.events.map((e) => ({ ...e, payload: JSON.parse(e.payload) }));
  d.now = asOf ?? Date.now();
  if (asOf === undefined) return d;
  d.events = d.events.filter((e) => e.at <= asOf);
  d.steps = d.steps.filter((s) => s.startedAt !== null && s.startedAt <= asOf).map((s) =>
    s.endedAt !== null && s.endedAt > asOf ? { ...s, state: "running", endedAt: null, durationMs: asOf - s.startedAt, costUsd: null, turns: null, exitSubtype: null, error: null, blocking: null } : s);
  d.decisions = d.decisions.filter((x) => x.at <= asOf);
  d.resumes = d.resumes.filter((x) => x.at <= asOf);
  d.questions = d.questions.filter((q) => q.askedAt <= asOf).map((q) => (q.repliedAt && q.repliedAt > asOf ? { ...q, reply: null, repliedAt: null } : q));
  const lastState = d.events.filter((e) => e.kind === "run.stateChanged").at(-1);
  if (lastState) d.run = { ...d.run, state: lastState.payload.to };
  d.asOf = asOf;
  return d;
}

/** Splits a run into rounds with their start reason, steps, incidents and ending. */
function analyse(d) {
  const ev = (kind) => d.events.filter((e) => e.kind === kind);
  const roundNums = [...new Set(d.steps.map((s) => s.round))].sort((a, b) => a - b);
  const starts = Object.fromEntries(ev("run.roundStarted").map((e) => [e.payload.round, e]));

  // Each pause for a human, with how long it lasted and what ended it.
  const waits = [];
  let open = null;
  for (const e of ev("run.stateChanged")) {
    const p = e.payload;
    if (p.to === "awaiting-human" || p.to === "awaiting-plan") open = { kind: p.to, at: e.at };
    else if (open && p.from === open.kind) { waits.push({ ...open, until: e.at }); open = null; }
  }
  if (open) waits.push({ ...open, until: null });

  const rounds = roundNums.map((n, i) => {
    const start = starts[n];
    const startAt = start?.at ?? d.run.createdAt;
    const endAt = starts[roundNums[i + 1]]?.at ?? Infinity;
    const steps = d.steps.filter((s) => s.round === n);
    const inRound = (at) => at >= startAt && at < endAt;
    const source = start ? start.payload.fix?.source ?? "verify" : "first";
    return { n, start, source, startAt, endAt, steps, inRound, events: d.events.filter((e) => inRound(e.at)), waits: waits.filter((w) => inRound(w.at)) };
  });

  rounds.forEach((r, i) => {
    const prev = rounds[i - 1];
    // Who started it and the one-line reason.
    if (r.source === "first") { r.who = "the trigger"; r.oneLine = null; r.headline = ""; }
    else if (r.source === "review") {
      const review = prev.steps.filter((s) => s.role === "review").at(-1);
      r.who = `review step #${review.ordinal}, ${review.model}`;
      r.headline = `From review step #${review.ordinal} (${review.model}), at the end of round ${prev.n}`;
      r.oneLine = review.reviewSummary ?? r.start.payload.fix.text;
      r.reviewStep = review;
    } else if (r.source === "human") {
      const sb = d.events.find((e) => e.kind === "run.sentBack" && Math.abs(e.at - r.start.at) < SAME_INSTANT_MS);
      r.who = sb?.payload.actor === "web" ? "you, in the web app" : sb?.payload.actor === "cli" ? "you, with the CLI" : sb?.payload.actor ?? "a human";
      r.oneLine = r.start.payload.fix.text;
      const w = prev.waits.at(-1);
      if (w) r.afterWaiting = w.until - w.at;
      r.sendBackNo = rounds.slice(0, i + 1).filter((x) => x.source === "human").length;
      r.headline = `From the ${sb?.payload.actor === "cli" ? "CLI" : "web app"}${r.afterWaiting ? `, ${dur(r.afterWaiting)} after round ${prev.n} reached you` : ""}`;
    } else if (r.source === "conflict") {
      const sync = prev.steps.filter((s) => s.role === "sync").at(-1);
      r.who = `sync step #${sync.ordinal}`;
      r.headline = `From sync step #${sync.ordinal}, in round ${prev.n}`;
      const files = r.start.payload.fix.text.split("\n").filter((l) => l.startsWith("- "));
      r.oneLine = `Merging the target branch into the run branch stopped on conflicts in ${plural(files.length, "file")}: ${files.slice(0, 3).map((f) => f.slice(2).split("/").at(-1)).join(", ")}${files.length > 3 ? ", ..." : ""}.`;
    }
    r.fullText = r.start?.payload.fix?.text ?? null;

    // Things that went wrong or needed a person inside the round.
    r.blocks = r.events.filter((e) => e.kind === "run.blocked");
    r.resumes = r.events.filter((e) => e.kind === "run.resumed");
    r.aborts = r.events.filter((e) => e.kind === "run.aborted");
    r.failed = r.steps.filter((s) => s.state === "failed" || s.state === "interrupted");
    r.credential = r.steps.filter((s) => s.authSource && !SUBSCRIPTION_AUTH_SOURCES.includes(s.authSource));
    r.cost = r.steps.reduce((a, s) => a + (s.costUsd ?? 0), 0);
    r.workMs = r.steps.reduce((a, s) => a + stepMs(s), 0);
    r.yourMs = r.waits.reduce((a, w) => a + ((w.until ?? d.now) - w.at), 0);
  });

  // How each round ended, in a few words; the next round's header gives the detail.
  const reviewRoundsUsed = rounds.filter((r) => r.source === "review").length;
  const lastMerge = d.steps.filter((x) => x.role === "merge").at(-1);
  const openQuestion = d.questions.find((q) => q.reply === null);
  rounds.forEach((r, i) => {
    const next = rounds[i + 1];
    const lastReview = r.steps.filter((x) => x.role === "review").at(-1);
    if (next) {
      r.ending = next.source === "review" ? { cls: "", text: "Review blocked it" }
        : next.source === "human" ? { cls: "", text: `You sent it back after ${next.afterWaiting ? dur(next.afterWaiting) : "review"}` }
        : next.source === "conflict" ? { cls: "", text: "Sync hit merge conflicts" }
        : { cls: "", text: `Round ${next.n} started` };
      return;
    }
    r.limitHit = Boolean(lastReview?.blocking) && reviewRoundsUsed >= MAX_FIX_ROUNDS;
  });

  const totals = {
    cost: d.steps.reduce((a, s) => a + (s.costUsd ?? 0), 0),
    workMs: d.steps.reduce((a, s) => a + stepMs(s), 0),
    yourMs: waits.reduce((a, w) => a + ((w.until ?? d.now) - w.at), 0),
  };
  return { rounds, waits, totals, openWait: waits.find((w) => w.until === null), lastMerge, openQuestion };
}

/** The run's status: a kind from STATUS plus a detail filled from stored fields. */
function runStatus(d, a) {
  const last = a.rounds.at(-1);
  const merged = d.events.find((e) => e.kind === "run.merged");
  const running = d.steps.find((x) => x.state === "running");
  const waited = a.openWait ? `for ${dur(d.now - a.openWait.at)}` : "";
  if (d.run.state === "done" || merged) return { kind: "merged", detail: merged ? when(merged.at) : "" };
  if (d.run.state === "aborted") { const ab = d.events.filter((e) => e.kind === "run.aborted").at(-1); return { kind: "aborted", detail: ab ? `by ${ab.payload.actor}, during ${ab.payload.from}` : "" }; }
  if (d.run.state === "blocked") { const b = d.events.filter((e) => e.kind === "run.blocked").at(-1); return { kind: "blocked", detail: b ? `at ${b.payload.step}, for ${dur(d.now - b.at)}` : "" }; }
  if (d.run.state === "queued") return { kind: "queued", detail: "" };
  if (d.run.state === "awaiting-plan") return { kind: "awaiting-plan", detail: waited };
  if (a.openQuestion) { const st = d.steps.find((x) => x.id === a.openQuestion.stepId); return { kind: "question", detail: `from ${st?.role ?? "the agent"}, ${dur(d.now - a.openQuestion.askedAt)} ago` }; }
  if (d.run.state === "awaiting-human") {
    if (a.lastMerge?.mergeStatus === "refused" && a.lastMerge.round === last.n) return { kind: "merge-refused", detail: `${a.lastMerge.mergeReason}, ${waited}` };
    if (last.limitHit) return { kind: "review-blocks", detail: `no fix rounds left, ${waited}` };
    return { kind: "ready", detail: waited };
  }
  return { kind: "working", detail: running ? `${running.role}, step ${running.ordinal}, ${dur(d.now - running.startedAt)}` : d.run.state, step: running };
}

function statusPill(st) {
  const def = STATUS[st.kind];
  return `<span class="status status-${def.tone}" role="status">${def.tone === "active" ? `<span class="spinner" aria-hidden="true"></span>` : `<span class="dot" aria-hidden="true"></span>`}<span class="status-label">${esc(def.label)}</span>${st.detail ? `<span class="status-detail">${esc(st.detail)}</span>` : ""}</span>`;
}

/** The banner that says where the run is now and what, if anything, it needs from you. */
function nowBanner(d, a) {
  const last = a.rounds.at(-1);
  const waiting = a.openWait ? ` Waiting ${dur(d.now - a.openWait.at)}.` : "";
  const merged = d.events.find((e) => e.kind === "run.merged");
  const closed = d.events.find((e) => e.kind === "run.closed");
  const aborted = d.events.filter((e) => e.kind === "run.aborted").at(-1);
  if (merged) return { cls: "now-ok", title: `Merged ${when(merged.at)}`, body: `Merge commit <code>${esc(merged.payload.mergeSha.slice(0, 10))}</code>${closed ? `; task closed in <code>${esc(closed.payload.closeSha.slice(0, 10))}</code>` : ""}.`, actions: [] };
  if (d.run.state === "aborted") return { cls: "now-bad", title: `Aborted by ${esc(aborted?.payload.actor ?? "someone")} ${aborted ? when(aborted.at) : ""}`, body: `Stopped during ${esc(aborted?.payload.from ?? "an unknown step")}.`, actions: ["Retry"] };
  if (d.run.state === "blocked") {
    const b = last.blocks.at(-1);
    return { cls: "now-bad", title: `Blocked at ${esc(b?.payload.step)} for ${dur(d.now - b.at)}`, body: esc(b?.payload.reason), actions: ["Resume", "Retry", "Abort"] };
  }
  if (a.openQuestion) {
    const step = d.steps.find((x) => x.id === a.openQuestion.stepId);
    return { cls: "now-attn", title: `The ${esc(step?.role ?? "agent")} step is asking you a question`, body: `<div class="now-question">${marked.parse(clip(a.openQuestion.question, 600))}</div>Asked ${dur(d.now - a.openQuestion.askedAt)} ago.`, actions: ["Reply"] };
  }
  if (d.run.state === "awaiting-human") {
    if (a.lastMerge?.mergeStatus === "refused" && a.lastMerge.round === last.n) return { cls: "now-attn", title: `Merge refused: ${esc(a.lastMerge.mergeReason)}`, body: `${esc(clip(a.lastMerge.mergeDetail ?? "", 300))}.${waiting}`, actions: ["Approve again", "Send back", "Abort"] };
    if (last.limitHit) return { cls: "now-attn", title: "Needs your decision: the review still blocks", body: `The review blocked round ${last.n}, and the run has used its ${MAX_FIX_ROUNDS} automatic fix rounds. Read the review below, then send it back with directions or approve it anyway.${waiting}`, actions: ["Approve", "Send back", "Abort"] };
    return { cls: "now-attn", title: "Ready for your review", body: `Round ${last.n} passed review.${waiting}`, actions: ["Approve", "Send back", "Abort"] };
  }
  if (d.run.state === "awaiting-plan") return { cls: "now-attn", title: "Plan ready for your review", body: waiting.trim(), actions: ["Approve plan", "Send back"] };
  const running = last.steps.find((x) => x.state === "running");
  if (running) return { cls: "now-active", title: `Working: ${esc(running.role)} (step #${running.ordinal}, round ${last.n})`, body: `Running for ${dur(d.now - running.startedAt)}${running.model ? ` on ${esc(running.model)}` : ""}.`, actions: ["Abort"] };
  return { cls: "", title: esc(d.run.state), body: "", actions: [] };
}

function pathStrip(d, a) {
  const pills = a.rounds.map((r) => {
    const s = SOURCE[r.source];
    const label = r.source === "human" ? `sent back #${r.sendBackNo}` : s.chip;
    const now = r === a.rounds.at(-1) ? ` path-now tone-${STATUS[a.status.kind].tone}` : "";
    return `<a class="path-pill ${s.cls}${now}" data-n="${r.n}" href="#run${d.run.id}-r${r.n}" onclick="openRound(this)" title="${esc(r.oneLine ? clip(r.oneLine, 300) : "")}"><span class="path-n">Round ${r.n}</span> <span class="path-actor">${r.source === "first" ? "" : `${ACTOR_LABEL[s.actor]}:`}</span> ${esc(label)}${r.blocks.length ? ` <span class="path-flag">blocked</span>` : ""}</a>`;
  });
  return `<nav class="path" aria-label="Rounds, newest first">${pills.reverse().join("")}</nav>`;
}

function stepRow(s, d) {
  const plumbing = PLUMBING_ROLES.includes(s.role);
  const resume = s.resumeId ? d.resumes.find((r) => r.id === s.resumeId) : null;
  const chips = [];
  if (s.role === "review" && s.blocking !== null) chips.push(s.blocking ? `<span class="chip chip-blocking">blocking</span>` : `<span class="chip chip-done">passed</span>`);
  if (s.state === "asked") chips.push(`<span class="chip chip-asked">asked you a question</span>`);
  else if (s.state !== "done" && s.state !== "running") chips.push(`<span class="chip chip-bad">${esc(s.state)}</span>`);
  if (s.state === "running") chips.push(`<span class="chip chip-running"><span class="spinner spinner-sm" aria-hidden="true"></span>running</span>`);
  if (s.mergeStatus === "refused") chips.push(`<span class="chip chip-bad">refused: ${esc(s.mergeReason)}</span>`);
  if (s.mergeStatus === "merged") chips.push(`<span class="chip chip-done">merged</span>`);
  if (resume) {
    const lim = [resume.turns && `${resume.turns} turns`, resume.minutes && `${resume.minutes} min`, resume.budget_usd && `+${usd(resume.budget_usd)} budget`].filter(Boolean).join(", ");
    chips.push(`<span class="chip chip-human">resumed by ${esc(resume.actor)}${lim ? `: ${esc(lim)}` : ""}</span>`);
  }
  const warn = s.authSource && !SUBSCRIPTION_AUTH_SOURCES.includes(s.authSource) ? `<div class="step-auth-warning">Not the subscription login (credential source: ${esc(s.authSource)})</div>` : "";
  const refusal = s.mergeStatus === "refused" ? `<div class="step-problem">${esc(clip(s.mergeDetail ?? "", 240))}</div>` : "";
  const problem = refusal ? refusal : s.error ? `<div class="step-problem">${esc(s.error)}</div>` : s.exitSubtype && s.exitSubtype !== "success" ? `<div class="step-problem">${esc(s.exitSubtype)}</div>` : "";
  return `<tr class="st ${plumbing ? "st-plumbing" : ""}">
  <td class="st-n">${s.ordinal}</td>
  <td class="st-role">${esc(s.role)} ${chips.join(" ")}${problem}${warn}</td>
  <td class="st-model">${esc(s.model ?? "")}</td>
  <td class="st-time">${s.startedAt ? clock(s.startedAt) : ""}</td>
  <td class="num">${s.startedAt ? dur(s.state === "running" ? d.now - s.startedAt : stepMs(s)) : ""}</td>
  <td class="num st-turns">${s.turns ?? ""}</td>
  <td class="num">${s.costUsd == null ? "" : usd(s.costUsd)}</td>
  <td class="st-link">${s.sessionId ? `<a href="#" title="Session ${esc(s.sessionId)}">transcript</a>` : ""}</td>
</tr>`;
}

function noteRow(at, cls, label, html) {
  return `<tr class="note ${cls}"><td></td><td colspan="7"><span class="note-label">${esc(label)}</span> ${html} <span class="note-time">${clock(at)}</span></td></tr>`;
}

/** Non-step things that happened inside a round, as rows sorted in among the steps. */
function roundNotes(d, r) {
  const rows = [];
  for (const e of r.events) {
    const p = e.payload;
    if (e.kind === "run.prepareFinished") {
      const bad = p.commands.filter((c) => c.exitCode !== 0);
      rows.push({ at: e.at, html: noteRow(e.at, bad.length ? "note-bad" : "note-quiet", "setup", p.commands.map((c) => `<code>${esc(c.command)}</code>${c.exitCode ? ` exit ${c.exitCode}` : ""}`).join(", ")) });
    }
    if (e.kind === "run.planRevision") rows.push({ at: e.at, html: noteRow(e.at, "note-human", "You sent the plan back", `<q>${esc(p.comment)}</q>`) });
    if (e.kind === "run.planApproved") rows.push({ at: e.at, html: noteRow(e.at, "note-human", "You approved the plan", "") });
    if (e.kind === "run.blocked") {
      const left = d.events.find((x) => x.id > e.id && x.kind === "run.stateChanged" && x.payload.from === "blocked");
      rows.push({ at: e.at, html: noteRow(e.at, "note-bad", `Blocked at ${p.step}`, `${esc(p.reason)} <span class="muted">(${left ? `for ${dur(left.at - e.at)}` : "still blocked"})</span>`) });
    }
    if (e.kind === "run.aborted") rows.push({ at: e.at, html: noteRow(e.at, "note-bad", "Aborted", `by ${esc(p.actor)} during ${esc(p.from)}`) });
    if (e.kind === "run.replied") rows.push({ at: e.at, html: noteRow(e.at, "note-human", "You replied", `<q>${esc(p.reply)}</q>`) });
    if (e.kind === "run.approved") rows.push({ at: e.at, html: noteRow(e.at, "note-human", "You approved", "") });
    if (e.kind === "run.merged") rows.push({ at: e.at, html: noteRow(e.at, "note-ok", "Merged", `<code>${esc(p.mergeSha.slice(0, 10))}</code>${p.testsRan ? `, merge tests passed` : ""}`) });
  }
  for (const w of r.waits) {
    const forQuestion = d.questions.some((q) => Math.abs(q.askedAt - w.at) < 60_000);
    const label = w.kind === "awaiting-plan" ? "Plan waited for you" : forQuestion ? "Waited for your answer" : "Waited for you";
    rows.push({ at: w.at + 1, html: noteRow(w.at, w.until ? "note-wait" : "note-now", w.until ? label : "Waiting for you now", w.until ? dur(w.until - w.at) : `since ${when(w.at)}`) });
  }
  for (const q of d.questions) {
    if (r.steps.some((s) => s.id === q.stepId)) rows.push({ at: q.askedAt, html: noteRow(q.askedAt, "note-human", "Agent asked", `<details class="inline"><summary>${esc(clip(q.question, 140))}</summary><div class="md">${marked.parse(q.question)}</div></details>`) });
  }
  return rows;
}

function roundCard(d, r, isLast) {
  const s = SOURCE[r.source];
  const flags = [
    r.blocks.length && `<span class="flag flag-bad">${r.blocks.length > 1 ? `blocked ${r.blocks.length} times` : "blocked"}</span>`,
    r.aborts.length && `<span class="flag flag-bad">aborted</span>`,
    r.resumes.length && `<span class="flag">${r.resumes.length > 1 ? `resumed ${r.resumes.length} times` : "resumed"}</span>`,
    r.credential.length && `<span class="flag flag-bad">non-subscription login</span>`,
  ].filter(Boolean).join(" ");
  const label = r.source === "human" ? `sent back #${r.sendBackNo}` : s.chip;
  const reasonBody = r.source === "first" ? "" : r.source === "human"
    ? `<blockquote>${marked.parse(r.oneLine)}</blockquote>`
    : `<p>${esc(r.oneLine)}</p><details class="why-full"><summary>${r.source === "review" ? "Read the full review" : "Show the full instructions the fix step got"}</summary><div class="md">${marked.parse(r.fullText ?? "")}</div></details>`;
  const rows = [...r.steps.map((st) => ({ at: st.startedAt ?? 0, html: stepRow(st, d) })), ...roundNotes(d, r)].sort((x, y) => x.at - y.at);
  return `<details class="round ${s.cls}" id="run${d.run.id}-r${r.n}" ${isLast ? "open" : ""}>
  <summary class="round-sum">
    <div class="round-line1"><span class="round-n">Round ${r.n}: ${ROUND_PURPOSE[r.start?.payload.from ?? "none"]}</span> <span class="src-chip">${r.source === "first" ? "" : actorTag(s.actor)}${esc(label)}</span> <span class="flags">${flags}</span> <span class="round-meta">${when(r.startAt)} &middot; ${dur(r.workMs)} agent time &middot; ${usd(r.cost)}</span></div>
    ${r.source === "first" ? "" : `<div class="round-started"><span class="lead">Why:</span> ${esc(clip(r.oneLine, ONE_LINE_MAX))}</div>`}
  </summary>
  <div class="round-body">
    ${r.source === "first" ? "" : `<div class="why"><div class="why-head">${esc(r.headline)}, ${when(r.startAt)}</div>${reasonBody}</div>`}
    <table class="steps">
      <thead><tr><th class="st-n">#</th><th>Step <span class="muted">(numbered across the run)</span></th><th class="st-model">Model</th><th>Started</th><th class="num">Duration</th><th class="num st-turns">Turns</th><th class="num">Cost</th><th></th></tr></thead>
      <tbody>${rows.map((x) => x.html).join("\n")}</tbody>
    </table>
  </div>
</details>`;
}

function runView(d, caption) {
  const a = analyse(d);
  a.status = runStatus(d, a);
  d.statusNow = a.status;
  const counts = {};
  for (const r of a.rounds) if (r.source !== "first") counts[r.source] = (counts[r.source] ?? 0) + 1;
  const loopText = Object.entries(counts).map(([k, n]) => (k === "human" ? `${n} sent back by you` : `${n} ${SOURCE[k].chip}`)).join(", ");
  const cur = a.rounds.at(-1);
  const src = SOURCE[cur.source];
  const curLabel = cur.source === "human" ? `sent back #${cur.sendBackNo}` : src.chip;
  const open = HISTORY_OPEN_FOR.includes(a.status.kind);
  const totals = `${plural(a.rounds.length, "round")}, ${plural(d.steps.length, "step")}, ${dur(a.totals.workMs)} agent time, ${usd(a.totals.cost)}`;
  return `<section class="runview">
  <p class="mock-caption">${esc(caption)}${d.asOf ? ` <span class="asof">as it looked on ${esc(when(d.asOf))}</span>` : ""} <span class="asof">status: ${esc(STATUS[a.status.kind].label)}</span></p>
  <details class="history ${src.cls}" ${open ? "open" : ""}>
    <summary class="history-sum">
      <span class="hist-closed"><span class="round-n">Round ${cur.n}: ${ROUND_PURPOSE[cur.start?.payload.from ?? "none"]}</span> <span class="src-chip">${cur.source === "first" ? "" : actorTag(src.actor)}${esc(curLabel)}</span> <span class="hist-why">${cur.oneLine ? esc(clip(cur.oneLine, ONE_LINE_MAX)) : ""}</span></span>
      <span class="hist-open">Hide history</span>
      <span class="hist-totals">${esc(totals)}</span>
    </summary>
    <div class="rounds">${a.rounds.map((r, i) => roundCard(d, r, i === a.rounds.length - 1)).reverse().join("\n")}</div>
  </details>
</section>`;
}

const CAPTIONS = {
  "71@": "Waiting on you after the automatic fix rounds ran out",
  "52@": "Blocked",
  "52@w": "Working",
  "51@": "The agent asked a question",
  "44@": "Merge refused",
  66: "Merged after review rounds and send-backs",
};
const views = process.argv.slice(2).map((arg) => { const [id, rest = ""] = arg.split("@"); const key = rest.replace(/[0-9]/g, ""); const asOf = Number(rest.replace(/[^0-9]/g, "")) || undefined; return { id: Number(id), asOf, key: asOf ? `${id}@${key}` : Number(id) }; });

process.stdout.write(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Run timeline mockup v2</title>
<link rel="stylesheet" href="${STYLESHEET}">
<style>
  main { max-width: 1100px; margin: 0 auto; padding: 1.5rem; }
  .mock-note { background: var(--info-callout-bg); border-left: 4px solid var(--info-callout-border); padding: 0.6rem 0.9rem; margin-bottom: 2rem; font-size: 0.9rem; }
  .asof { text-transform: none; letter-spacing: 0; background: var(--info-bg); border-radius: 4px; padding: 0 0.35rem; margin-left: 0.4rem; }
  .mock-caption { font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); margin: 0 0 0.4rem; }
  .runview { margin-bottom: 3.5rem; }
  .run-head { display: flex; align-items: baseline; justify-content: space-between; gap: 1rem; flex-wrap: wrap; margin-bottom: 0.6rem; }
  .run-stats { display: flex; gap: 1.2rem; font-size: 0.9rem; color: var(--callout-muted); }
  .run-stats b { color: var(--text); font-variant-numeric: tabular-nums; }

  .now { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: 0.8rem 1rem; border-radius: 8px; border: 1px solid var(--border); background: var(--panel); margin-bottom: 0.8rem; }
  .now-title { font-weight: 650; font-size: 1.02rem; }
  .now-body { font-size: 0.9rem; color: var(--callout-muted); margin-top: 0.15rem; }
  .now-attn { background: var(--attention-bg); border-color: var(--attention-border); }
  .now-attn .now-title { color: var(--attention-title); }
  .now-ok { background: var(--ok-bg); border-color: #9fd3ae; }
  .now-ok .now-title { color: var(--ok-text); }
  .now-bad { background: var(--error-bg); border-color: var(--error-border); }
  .now-actions { display: flex; gap: 0.4rem; flex-shrink: 0; }
  .now-actions button { font: inherit; font-size: 0.85rem; padding: 0.3rem 0.8rem; border-radius: 6px; border: 1px solid var(--control-border); background: var(--panel); cursor: pointer; }
  .now-actions button.primary { background: var(--accent); border-color: var(--accent); color: #fff; }

  .path { display: flex; align-items: center; flex-wrap: wrap; gap: 0.3rem; margin: 0 0 1rem; font-size: 0.82rem; }
  .path-pill { text-decoration: none; color: var(--text); border: 1px solid var(--border); border-radius: 999px; padding: 0.15rem 0.6rem; background: var(--panel); }
  .path-pill:hover { border-color: var(--accent); }
  .path-n { font-weight: 700; }
  .path-sep { color: var(--muted); }
  .path-flag { color: var(--error-text); font-weight: 600; }

  .src-first { --src: #8a94a3; --src-bg: #f1f3f6; --src-fg: #3d4752; }
  .src-review { --src: #7c5cc4; --src-bg: #f1ebfc; --src-fg: #3f2a73; }
  .src-human { --src: #e8590c; --src-bg: #fff0e0; --src-fg: #7a2e00; }
  .src-conflict { --src: #c99400; --src-bg: #fff6dc; --src-fg: #6b4a00; }
  .src-verify { --src: #d64545; --src-bg: #fde8e8; --src-fg: #7a1f1f; }
  .path-pill::before { content: ""; display: inline-block; width: 0.55rem; height: 0.55rem; border-radius: 50%; background: var(--src); margin-right: 0.35rem; vertical-align: 0.02rem; }
  .src-chip { display: inline-block; font-size: 0.75rem; font-weight: 600; padding: 0.05rem 0.5rem; border-radius: 999px; background: var(--src-bg); color: var(--src-fg); border: 1px solid var(--src); }

  .rounds { display: flex; flex-direction: column; gap: 0.6rem; }
  .round { background: var(--panel); border: 1px solid var(--border); border-left: 4px solid var(--src); border-radius: 6px; }
  .round-sum { list-style: none; cursor: pointer; padding: 0.65rem 0.9rem; display: grid; gap: 0.2rem; }
  .round-sum::-webkit-details-marker { display: none; }
  .round-sum::before { content: ""; }
  .round-line1 { display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap; }
  .round-line1 .round-n::before { content: "\\25B8"; display: inline-block; width: 1rem; color: var(--muted); transition: transform 0.1s; }
  .round[open] .round-line1 .round-n::before { transform: rotate(90deg); }
  .round-n { font-weight: 700; }
  .round-meta { margin-left: auto; font-size: 0.82rem; color: var(--muted); font-variant-numeric: tabular-nums; }
  .round-line2 { font-size: 0.9rem; color: var(--callout-muted); padding-left: 1rem; }
  .round[open] .round-line2 { display: none; }
  .round-end { font-size: 0.82rem; padding-left: 1rem; color: var(--muted); }
    .end-attn { color: var(--attention-title); font-weight: 600; }
    .end-ok { color: var(--ok-text); }
  .end-bad { color: var(--error-text); }
  .flag { font-size: 0.72rem; font-weight: 600; padding: 0.02rem 0.45rem; border-radius: 4px; background: var(--info-bg); color: var(--callout-muted); }
  .flag-bad { background: var(--error-bg); color: var(--error-text); }

  .round-body { padding: 0 0.9rem 0.8rem; }
  .why { background: var(--src-bg); border-radius: 6px; padding: 0.6rem 0.8rem; margin-bottom: 0.7rem; }
  .why-head { font-weight: 600; font-size: 0.9rem; color: var(--src-fg); }
  .why-text p { margin: 0.3rem 0 0; font-size: 0.92rem; }
  .why-text blockquote { margin: 0.4rem 0 0; padding: 0.1rem 0 0.1rem 0.7rem; border-left: 3px solid var(--src); font-size: 0.92rem; }
  .why-text blockquote p { margin: 0.2rem 0; }
  .why-full { margin-top: 0.4rem; font-size: 0.85rem; }
  .why-full summary { cursor: pointer; color: var(--accent); }
  .md { background: var(--panel); border: 1px solid var(--border); border-radius: 4px; padding: 0.2rem 0.9rem; margin-top: 0.4rem; max-height: 26rem; overflow: auto; font-size: 0.88rem; }
  .md h2 { font-size: 1rem; margin: 0.8rem 0 0.3rem; } .md h3 { font-size: 0.92rem; margin: 0.7rem 0 0.2rem; }

  table.steps { width: 100%; border-collapse: collapse; font-size: 0.88rem; }
  .steps th { text-align: left; font-weight: 600; font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.03em; color: var(--muted); padding: 0.3rem 0.5rem; border-bottom: 1px solid var(--border); }
  .steps td { padding: 0.35rem 0.5rem; border-bottom: 1px solid #eef0f3; vertical-align: top; }
  .steps .num { text-align: right; font-variant-numeric: tabular-nums; }
  .st-n { width: 2rem; color: var(--muted); text-align: right; font-variant-numeric: tabular-nums; }
  .st-role { font-weight: 550; }
  .st-time { white-space: nowrap; color: var(--callout-muted); }
  .st-plumbing td { color: var(--muted); font-size: 0.82rem; padding-top: 0.2rem; padding-bottom: 0.2rem; }
  .st-plumbing .st-role { font-weight: 400; }
  .step-problem { font-weight: 400; color: var(--error-text); font-size: 0.82rem; margin-top: 0.15rem; }
  .chip-blocking, .chip-bad { background: var(--error-bg); border-color: var(--error-border); color: var(--error-text); }
  .chip { margin-left: 0.2rem; font-size: 0.72rem; }
  .chip-asked { background: var(--needs-bg); border-color: var(--needs-border); color: var(--attention-title); }

  .note td { font-size: 0.84rem; padding-top: 0.3rem; padding-bottom: 0.3rem; }
  .note-label { font-weight: 600; margin-right: 0.3rem; }
  .note-time { float: right; color: var(--muted); font-variant-numeric: tabular-nums; }
  .note-quiet td { color: var(--muted); font-size: 0.8rem; }
  .note-human td:nth-child(2) { box-shadow: inset 3px 0 0 var(--needs-border); background: #fffaf4; }
  .note-wait td { color: var(--muted); font-style: italic; }
  .note-now td:nth-child(2) { background: var(--attention-bg); color: var(--attention-title); font-weight: 600; }
  .note-bad td:nth-child(2) { background: var(--error-bg); color: var(--error-text); }
  .note-ok td:nth-child(2) { background: var(--ok-bg); color: var(--ok-text); }
  .rounds.newest-first { flex-direction: column-reverse; }
  .controls { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; font-size: 0.88rem; margin-bottom: 0.8rem; }
  .glossary { background: var(--panel); border: 1px solid var(--border); border-radius: 6px; padding: 0.5rem 0.9rem; margin-bottom: 2rem; font-size: 0.88rem; }
  .glossary summary { cursor: pointer; font-weight: 600; }
  .glossary dl { display: grid; grid-template-columns: 5rem 1fr; gap: 0.4rem 0.8rem; margin: 0.6rem 0 0.2rem; }
  .glossary dt { font-weight: 700; } .glossary dd { margin: 0; }
  .levels { font-size: 0.85rem; color: var(--muted); margin-right: auto; margin-left: 0.6rem; }
  .status { display: inline-flex; align-items: center; gap: 0.4rem; font-size: 0.82rem; font-weight: 650; padding: 0.15rem 0.65rem 0.15rem 0.5rem; border-radius: 999px; border: 1px solid; white-space: nowrap; }
  .status-detail { font-weight: 400; opacity: 0.9; }
  .status-detail::before { content: "\\00B7"; margin-right: 0.4rem; }
  .status-active { background: var(--active-border); border-color: var(--active-border); color: #fff; }
  .status-you { background: var(--needs-border); border-color: var(--needs-border); color: #fff; }
  .status-bad { background: var(--error-border); border-color: var(--error-border); color: #fff; }
  .status-ok { background: var(--ok-bg); border-color: #9fd3ae; color: var(--ok-text); }
  .status-idle { background: var(--info-bg); border-color: var(--border); color: var(--callout-muted); }
  .status-dead { background: #eceef1; border-color: #c4cad2; color: #4a5663; }
  .status .dot { width: 0.5rem; height: 0.5rem; border-radius: 50%; background: currentColor; }
  .spinner { width: 0.75rem; height: 0.75rem; border-radius: 50%; border: 2px solid rgba(255,255,255,0.35); border-top-color: #fff; animation: spin 0.8s linear infinite; }
  .spinner-sm { width: 0.6rem; height: 0.6rem; border-color: rgba(11,114,133,0.25); border-top-color: var(--active-border); margin-right: 0.3rem; display: inline-block; vertical-align: -0.05rem; }
  @keyframes spin { to { transform: rotate(360deg); } }
  @media (prefers-reduced-motion: reduce) { .spinner { animation-duration: 2.4s; } }
  .chip-running { background: var(--active-bg); border-color: var(--active-border); color: var(--active-border); font-weight: 600; }
  .round-status { padding-left: 1rem; margin-top: 0.15rem; }
  .run-head h2 { display: inline; }
  .run-head { align-items: center; }
  .path-now.tone-active { border-color: var(--active-border); }
  .path-now.tone-you { border-color: var(--needs-border); }
  .path-now.tone-bad { border-color: var(--error-border); }
  .path-now.tone-ok { border-color: #9fd3ae; }
  .status-ref { margin-bottom: 3rem; }
  .status-ref h2 { margin-bottom: 0.3rem; }
  .status-ref table { background: var(--panel); }
  .history { border-radius: 6px; }
  .history-sum { list-style: none; cursor: pointer; display: flex; align-items: center; gap: 0.6rem; padding: 0.55rem 0.9rem; background: var(--panel); border: 1px solid var(--border); border-left: 4px solid var(--src); border-radius: 6px; }
  .history-sum::-webkit-details-marker { display: none; }
  .history-sum::before { content: "\\25B8"; color: var(--muted); }
  .history[open] > .history-sum::before { content: "\\25BE"; }
  .history[open] > .history-sum { border: none; background: none; padding: 0 0 0.5rem; }
  .hist-closed { display: flex; align-items: center; gap: 0.5rem; min-width: 0; flex: 1; }
  .hist-closed .round-n, .hist-closed .src-chip { white-space: nowrap; flex-shrink: 0; }
  .hist-why { color: var(--callout-muted); font-size: 0.88rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0; }
  .hist-open { display: none; color: var(--accent); font-size: 0.88rem; flex: 1; }
  .history[open] .hist-closed { display: none; }
  .history[open] .hist-open { display: inline; }
  .hist-totals { color: var(--muted); font-size: 0.82rem; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .why-head { font-weight: 400 !important; font-size: 0.82rem !important; color: var(--callout-muted) !important; }
  .actor { display: inline-block; font-size: 0.68rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em; padding: 0 0.35rem; border-radius: 3px; margin-right: 0.35rem; vertical-align: 0.05rem; }
  .actor-auto { background: #e4e8ee; color: #34404d; }
  .actor-you { background: var(--needs-border); color: #fff; }
  .src-chip { display: inline-flex; align-items: center; font-size: 0.8rem; font-weight: 600; padding: 0.1rem 0.55rem 0.1rem 0.2rem; border-radius: 4px; background: var(--src-bg); color: var(--src-fg); border: 1px solid var(--src); }
  .src-first .src-chip { padding-left: 0.55rem; }
  .round-started, .round-end { font-size: 0.88rem; padding-left: 1rem; color: var(--callout-muted); }
  .round-end { font-size: 0.82rem; }
  .round-end::before { content: none; }
  .lead { font-weight: 600; color: var(--text); margin-right: 0.2rem; }
  .end-attn .lead, .end-attn { color: var(--attention-title); }
  .end-bad .lead { color: var(--error-text); }
  .end-active { color: var(--active-border); font-weight: 600; }
  .round[open] .round-started { display: none; }
  .round[open] .flags { display: none; }
  .path-actor { color: var(--muted); font-size: 0.75rem; }
  .path-now { font-weight: 600; border-width: 2px; }
  .path-now.end-attn { border-color: var(--attention-border); }
  .path-now.end-bad { border-color: var(--error-border); }
  .path-now.end-active { border-color: var(--active-border); }
  .now-active { background: var(--active-bg); border-color: var(--active-border); }
  .now-active .now-title { color: var(--active-border); }
  .now-question { background: var(--panel); border-radius: 4px; padding: 0.1rem 0.7rem; margin: 0.4rem 0; color: var(--text); max-height: 12rem; overflow: auto; }
  .chip-human { background: #fffaf4; border-color: var(--needs-border); color: var(--attention-title); }
  @media (max-width: 760px) {
    main { padding: 0.8rem; }
    .st-model, .st-turns, .steps th:nth-child(4), .steps td:nth-child(3), .steps td:nth-child(4), .steps td:nth-child(6) { display: none; }
    .now { flex-direction: column; align-items: stretch; }
    .round-meta { margin-left: 0; width: 100%; }
    .run-stats { flex-wrap: wrap; gap: 0.6rem; }
    .note-time { float: none; display: block; }
  }
  details.inline { display: inline; } details.inline summary { display: inline; cursor: pointer; }
</style>
<script>

  function openRound(a) { const el = document.querySelector(a.getAttribute("href")); if (el) el.open = true; }
</script></head>
<body><main>
<h1 style="margin-bottom:0.6rem">Run history (mockup v4)</h1>

<div class="mock-note">Static mockup from real runs in <code>~/.factory/state.db</code>. Rounds are listed newest first; steps inside a round oldest first. Views marked "as it looked on" replay a run up to that moment. The status pill is the TASK-119 component; it sits in the run header and on the current round.</div>
<section class="status-ref"><h2>Every status the pill can show</h2><p class="muted">The run state picks one of these; awaiting-human is split by one stored fact (an open question, a refused merge, a review that still blocks with no fix rounds left). The detail is a fixed template per status.</p>
<table class="steps"><thead><tr><th>Pill</th><th>Run state and condition</th><th>Detail template</th></tr></thead><tbody>
${[
  ["queued", "", "queued", ""],
  ["working", "verify, step 17, 9m 27s", "claimed, worktree, prepare, plan, implement, fix, sync, verify, review, evidence, merging", "role, step number, time running"],
  ["awaiting-plan", "for 3m 51s", "awaiting-plan", "time waiting"],
  ["question", "from fix, 35s ago", "awaiting-human, an unanswered question", "step role, time since asked"],
  ["merge-refused", "conflict, for 1m 23s", "awaiting-human, latest merge step in this round refused", "refusal reason, time waiting"],
  ["review-blocks", "no fix rounds left, for 26m 17s", "awaiting-human, last review blocking and fix round limit reached (new event)", "time waiting"],
  ["ready", "for 41m 15s", "awaiting-human, otherwise", "time waiting"],
  ["blocked", "at verify, for 20m 00s", "blocked", "blocked step, time blocked"],
  ["aborted", "by web, during verify", "aborted", "actor, step it stopped in"],
  ["merged", "Dec 10, 11:58 PM", "done", "merge time"],
].map(([k, ex, cond, tmpl]) => `<tr><td>${statusPill({ kind: k, detail: ex })}</td><td>${esc(cond)}</td><td>${esc(tmpl)}</td></tr>`).join("")}
</tbody></table></section>
${views.map((v) => runView(load(v.id, v.asOf), CAPTIONS[v.key] ?? "")).join("\n")}
</main></body></html>
`);
