import type { Statement } from "../store/store.js";
import { isClosedByChange, replacementIndex, resolveAbout } from "./replacements.js";
import {
  CLOSING_THREAD_STATUSES,
  STATEMENT_AUTHOR,
  STATEMENT_KIND,
  STATEMENT_NEXT,
  THREAD_BODY_MAX_CHARS,
  THREAD_STATUS,
  statementRole,
} from "./constants.js";

/** Which problems and choices count: those raised in a round below `raisedBefore`, judged by verdicts up to `throughRound`. Both default to no limit. */
export interface ThreadLimits {
  raisedBefore?: number;
  throughRound?: number;
}

/** Who a prompt's thread list is for: the review (not asked about problems factory and verify write themselves), or anyone else. */
export type ThreadAudience = "all" | "review";

/** The open threads of a run and the operator's statements: what a later round's prompt lists. */
export interface ThreadsContext {
  threads: readonly Statement[];
  operator: readonly Statement[];
  /** The fix agent's latest reply to a thread by its ref, shown under the thread so the next reader sees a decline. */
  fixReplies?: ReadonlyMap<string, Statement>;
}

const THREAD_STATUSES: readonly string[] = Object.values(THREAD_STATUS);
const refNumber = (s: Pick<Statement, "ref">): number => Number(s.ref.slice(1));

export function latestThreadVerdicts(statements: readonly Statement[], throughRound: number) {
  const latest = new Map<string, Statement>();
  statements
    .filter((s) => s.kind === STATEMENT_KIND.verdict && s.round <= throughRound && s.status !== null && THREAD_STATUSES.includes(s.status))
    .sort((a, b) => refNumber(a) - refNumber(b))
    .forEach((v) => v.replyTo.forEach((ref) => latest.set(ref, v)));
  return latest;
}

/**
 * The problems and choices still open (run-statements.md, Threads): raised in a round below `raisedBefore`,
 * whose latest verdict is not a closing one. A verdict counts when it replies to the statement, carries a
 * thread status and was written in a round up to `throughRound`; the latest in ref order wins, so a later
 * "not addressed" reopens a thread a "confirmed" closed. A thread a statement written in a round up to `throughRound`
 * replaced or a verdict withdrew is closed for good, and each row's `about` points at what replaced a replaced
 * statement.
 */
export function openThreads(statements: readonly Statement[], limits: ThreadLimits = {}): Statement[] {
  const raisedBefore = limits.raisedBefore ?? Number.POSITIVE_INFINITY;
  const throughRound = limits.throughRound ?? Number.POSITIVE_INFINITY;
  const latest = latestThreadVerdicts(statements, throughRound);
  const index = replacementIndex(statements, throughRound);
  return statements
    .filter((s) => (s.kind === STATEMENT_KIND.problem || s.kind === STATEMENT_KIND.choice) && s.round < raisedBefore)
    .filter((s) => !CLOSING_THREAD_STATUSES.includes(latest.get(s.ref)?.status ?? "") && !isClosedByChange(s.ref, index, throughRound))
    .map((s) => (s.about.length > 0 ? { ...s, about: resolveAbout(s.about, index) } : s))
    .sort((a, b) => refNumber(a) - refNumber(b));
}

/** Whether a problem is red. */
const isRed = (s: Statement): boolean => s.kind === STATEMENT_KIND.problem && s.severity === "red";

/** The open problems (of any author) with red severity, judged by verdicts up to `throughRound`. */
export function openRedProblems(statements: readonly Statement[], throughRound: number): Statement[] {
  return openThreads(statements, { throughRound }).filter(isRed);
}

/** The open problems (of any author, any severity) addressed to fix, judged by verdicts up to `throughRound`. */
export function openFixProblems(statements: readonly Statement[], throughRound: number): Statement[] {
  return openThreads(statements, { throughRound }).filter((s) => s.kind === STATEMENT_KIND.problem && s.next === STATEMENT_NEXT.fix);
}

/** The fix agent's latest reply (addressed or declined) to each statement, by ref. */
export function latestFixReplies(statements: readonly Statement[]): Map<string, Statement> {
  const replies = new Map<string, Statement>();
  statements
    .filter((s) => s.kind === STATEMENT_KIND.verdict && statementRole(s.author) === STATEMENT_AUTHOR.fix)
    .sort((a, b) => refNumber(a) - refNumber(b))
    .forEach((v) => v.replyTo.forEach((ref) => replies.set(ref, v)));
  return replies;
}

/** The statements the operator wrote as notes, such as a send-back comment, oldest first. */
export function operatorStatements(statements: readonly Statement[]): Statement[] {
  return statements
    .filter((s) => s.kind === STATEMENT_KIND.note && statementRole(s.author) === STATEMENT_AUTHOR.operator)
    .sort((a, b) => refNumber(a) - refNumber(b));
}

/** The text of a statement's body for a prompt, cut at the configured length. */
function shownBody(body: string): string {
  const text = body.trim();
  return text.length > THREAD_BODY_MAX_CHARS ? `${text.slice(0, THREAD_BODY_MAX_CHARS)}\n[cut: ${text.length - THREAD_BODY_MAX_CHARS} more characters]` : text;
}

const fixReplyLine = (reply: Statement | undefined): string[] =>
  reply ? [`  fix agent: ${reply.status}${reply.body.trim() ? `, ${reply.body.trim()}` : ""}`] : [];

const threadLinesWith = (replies: ReadonlyMap<string, Statement> | undefined) => (s: Statement): string[] => [
  `- \`${s.ref}\` (${s.kind}, round ${s.round}${s.severity ? `, ${s.severity}` : ""}${s.next ? `, next: ${s.next}` : ""}) ${s.title}`,
  ...(shownBody(s.body) ? [shownBody(s.body).replace(/^/gm, "  ")] : []),
  ...fixReplyLine(replies?.get(s.ref)),
];

/** Headings of the prompt sections. */
export const THREADS_HEADING = {
  open: "## Open problems and choices from earlier rounds",
  fix: "## Open problems to fix",
  alsoOpen: "## Also open",
  operator: "## What the operator said",
} as const;

export interface ThreadsSectionOptions {
  /** List the threads addressed to fix under their own heading, and the others under "Also open". */
  splitFix?: boolean;
  /** Leave out the operator's statements of this round, when the prompt shows them elsewhere. */
  skipOperatorRound?: number;
  /** Leave out these threads, by ref: the prompt lists them elsewhere. */
  excludeRefs?: readonly string[];
}

/**
 * The prompt text that lists open threads by id, then the operator's statements by round. An empty string
 * when there is nothing to list, so a first-round prompt, or a run without statements, is unchanged.
 */
export function threadsPromptSection(context: ThreadsContext, options: ThreadsSectionOptions = {}): string {
  const operator = context.operator.filter((s) => s.round !== options.skipOperatorRound);
  const threads = context.threads.filter((s) => !options.excludeRefs?.includes(s.ref));
  const threadLines = threadLinesWith(context.fixReplies);
  const blocks: string[] = [];
  if (options.splitFix) {
    const toFix = threads.filter((s) => s.next === STATEMENT_NEXT.fix);
    const rest = threads.filter((s) => s.next !== STATEMENT_NEXT.fix);
    if (toFix.length > 0) blocks.push([THREADS_HEADING.fix, ...toFix.flatMap(threadLines)].join("\n"));
    if (rest.length > 0) blocks.push([THREADS_HEADING.alsoOpen, ...rest.flatMap(threadLines)].join("\n"));
  } else if (threads.length > 0) {
    blocks.push([THREADS_HEADING.open, ...threads.flatMap(threadLines)].join("\n"));
  }
  if (operator.length > 0) {
    blocks.push([THREADS_HEADING.operator, ...operator.flatMap((s) => [`- Round ${s.round}:`, shownBody(s.body).replace(/^/gm, "  ")])].join("\n"));
  }
  return blocks.join("\n\n");
}

const IDENTITY_SEPARATOR = "\u0000";

/**
 * What makes two problems factory or verify wrote the same one in different rounds: the title plus the
 * requirements, check or task item the problem is about. Read from the row's `data`, never from its wording.
 */
export function problemIdentity(row: { title: string; data?: unknown }): string {
  const data = (row.data ?? {}) as { requirements?: string[]; check?: string; source?: string; number?: number };
  const subject = data.requirements ? data.requirements.join("; ") : data.check !== undefined ? `check ${data.check}` : data.source !== undefined ? `${data.source} ${data.number}` : "";
  return `${row.title.trim()}${IDENTITY_SEPARATOR}${subject}`;
}

/** The lines of a prompt's thread section followed by the instruction for the step; nothing when there is nothing to list. */
export function threadsBlock(threads: ThreadsContext | undefined, instruction: string): string[] {
  const section = threads ? threadsPromptSection(threads) : "";
  return section ? [section, "", instruction, ""] : [];
}
