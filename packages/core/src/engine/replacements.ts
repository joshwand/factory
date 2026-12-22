import type { Statement, StatementAbout } from "../store/store.js";
import { STATEMENT_KIND, THREAD_STATUS } from "./constants.js";

/** The latest change to a statement: the refs that replaced it, or the verdict that withdrew it, and the round it was written in. */
export interface ReplacedBy {
  refs: string[];
  round: number;
}
export interface WithdrawnBy {
  byRef: string;
  round: number;
}

/** Who stands in for whom in a run (run-statements.md, Changing a statement); rows are never edited, so this is read from them. */
export interface ReplacementIndex {
  /** Old ref to the statements that replaced it and the first round one of them was written in. */
  replacedBy: Map<string, ReplacedBy>;
  /** New ref to the refs it replaces (the reverse direction). */
  replaces: Map<string, string[]>;
  /** Ref to the first withdrawing verdict. */
  withdrawn: Map<string, WithdrawnBy>;
}

const refNumber = (ref: string): number => Number(ref.slice(1));
const byRef = (a: string, b: string): number => refNumber(a) - refNumber(b);

/** The replacements and withdrawals among the statements written in a round up to `throughRound` (default: all). */
export function replacementIndex(statements: readonly Statement[], throughRound: number = Number.POSITIVE_INFINITY): ReplacementIndex {
  const replacedBy = new Map<string, ReplacedBy>();
  const replaces = new Map<string, string[]>();
  const withdrawn = new Map<string, WithdrawnBy>();
  const ordered = statements.filter((s) => s.round <= throughRound).sort((a, b) => refNumber(a.ref) - refNumber(b.ref));
  for (const s of ordered) {
    if (s.replaces.length > 0) replaces.set(s.ref, [...s.replaces]);
    for (const old of s.replaces) {
      const entry = replacedBy.get(old);
      if (entry) {
        if (!entry.refs.includes(s.ref)) entry.refs.push(s.ref);
        entry.round = Math.min(entry.round, s.round);
      } else replacedBy.set(old, { refs: [s.ref], round: s.round });
    }
    if (s.kind === STATEMENT_KIND.verdict && s.status === THREAD_STATUS.withdrawn) {
      for (const target of s.replyTo) if (!withdrawn.has(target)) withdrawn.set(target, { byRef: s.ref, round: s.round });
    }
  }
  return { replacedBy, replaces, withdrawn };
}

/** The statements that stand in for `ref` now: the ref itself when nothing changed it, the last ones of a chain (several for a split), none when it was withdrawn. */
export function latestRefs(index: ReplacementIndex, ref: string): string[] {
  const out = new Set<string>();
  const seen = new Set<string>();
  const walk = (r: string): void => {
    if (seen.has(r)) return;
    seen.add(r);
    const next = index.replacedBy.get(r);
    if (next) next.refs.forEach(walk);
    else if (!index.withdrawn.has(r)) out.add(r);
  };
  walk(ref);
  return [...out].sort(byRef);
}

/** The statements `ref` came from, following replacements backward to ones that replaced nothing (several for a merge). */
export function earliestRefs(index: ReplacementIndex, ref: string): string[] {
  const out = new Set<string>();
  const seen = new Set<string>();
  const walk = (r: string): void => {
    if (seen.has(r)) return;
    seen.add(r);
    const before = index.replaces.get(r);
    if (before && before.length > 0) before.forEach(walk);
    else out.add(r);
  };
  walk(ref);
  return [...out].sort(byRef);
}

/** An `about` list with each reference to a replaced statement pointing at what replaced it; other kinds of reference are kept as they are. */
export function resolveAbout(about: readonly StatementAbout[], index: ReplacementIndex): StatementAbout[] {
  const out: StatementAbout[] = [];
  const add = (a: StatementAbout): void => {
    if (!out.some((o) => JSON.stringify(o) === JSON.stringify(a))) out.push(a);
  };
  for (const a of about) {
    if (a.type !== "statement") {
      add(a);
      continue;
    }
    const live = latestRefs(index, a.ref);
    if (live.length === 0) add(a);
    else live.forEach((ref) => add({ ...a, ref }));
  }
  return out;
}

/** Whether a replacement or withdrawal written in a round up to `throughRound` has closed the statement. */
export function isClosedByChange(ref: string, index: ReplacementIndex, throughRound: number = Number.POSITIVE_INFINITY): boolean {
  const replacedIn = index.replacedBy.get(ref)?.round;
  const withdrawnIn = index.withdrawn.get(ref)?.round;
  return (replacedIn !== undefined && replacedIn <= throughRound) || (withdrawnIn !== undefined && withdrawnIn <= throughRound);
}

export type StatementChange = "replaced" | "withdrawn";

/** One statement's place in the chain of changes: what the statements inspector shows. */
export interface StatementHistoryEntry {
  /** The statement's own ref, as written. */
  ref: string;
  kind: string;
  /** The statements that stand in for it now (forward); empty when it was withdrawn. */
  effectiveRefs: string[];
  /** The statements it replaced directly (backward). */
  predecessorRefs: string[];
  /** The statements at the start of its chain (backward, all the way). */
  originalRefs: string[];
  change: StatementChange | null;
  /** The round the change was written in. */
  changeRound: number | null;
  /** The first round the change counts from: the change round for problems and choices, the one after for a should. */
  effectiveFromRound: number | null;
}

/**
 * The history of every should, problem and choice of the run in both directions. A should counts from the round
 * after the change, because verify judges it in the round of the change before the change is known; a problem
 * or choice counts from the change round. `throughRound` limits it to what a prompt of that round could see.
 */
export function statementHistory(statements: readonly Statement[], throughRound: number = Number.POSITIVE_INFINITY): StatementHistoryEntry[] {
  const index = replacementIndex(statements, throughRound);
  const replaceable: readonly string[] = [STATEMENT_KIND.should, STATEMENT_KIND.problem, STATEMENT_KIND.choice];
  return statements
    .filter((s) => s.round <= throughRound && replaceable.includes(s.kind))
    .sort((a, b) => refNumber(a.ref) - refNumber(b.ref))
    .map((s): StatementHistoryEntry => {
      const replaced = index.replacedBy.get(s.ref);
      const withdrawn = index.withdrawn.get(s.ref);
      const change: StatementChange | null = replaced ? "replaced" : withdrawn ? "withdrawn" : null;
      const changeRound = replaced?.round ?? withdrawn?.round ?? null;
      return {
        ref: s.ref,
        kind: s.kind,
        effectiveRefs: latestRefs(index, s.ref),
        predecessorRefs: [...(index.replaces.get(s.ref) ?? [])].sort(byRef),
        originalRefs: earliestRefs(index, s.ref),
        change,
        changeRound,
        effectiveFromRound: changeRound === null ? null : s.kind === STATEMENT_KIND.should ? changeRound + 1 : changeRound,
      };
    });
}
