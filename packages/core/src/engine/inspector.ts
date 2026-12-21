import type { Statement } from "../store/store.js";
import { effectiveStatuses } from "./effective-status.js";
import { openThreads, latestThreadVerdicts } from "./threads.js";
import { statementHistory } from "./replacements.js";

/** Read-only projection. Restrict rows before resolving short IDs, which restart in every run. */
export function inspectStatements(rows: readonly Statement[], runId: number, round: number, stored = rows) {
  const records = rows.filter(s => s.runId === runId && s.round <= round);
  const all = stored.filter(s => s.runId === runId);
  const active = new Set(records.map(s => s.ref));
  const open = new Set(openThreads(records, { throughRound: round }).map(s => s.ref));
  const latest = latestThreadVerdicts(records, round);
  const statuses = new Map(effectiveStatuses(records, round).map(s => [s.should, s]));
  const history = new Map(statementHistory(records, round).map(s => [s.ref, s]));
  const related = new Map(all.map(s => [s.ref, new Set<string>()]));
  for (const s of all) {
    for (const ref of [...s.replyTo, ...s.replaces, ...s.about.flatMap(a => a.type === "statement" ? [a.ref] : [])]) {
      if (!related.has(ref)) continue;
      related.get(ref)!.add(s.ref);
      related.get(s.ref)!.add(ref);
    }
  }
  return all.map(record => {
    const { kind, ref } = record;
    const thread = kind === "problem" || kind === "choice";
    const change = history.get(ref);
    return {
      record, history: change, related: [...related.get(ref)!],
      state: !active.has(ref) ? "Excluded from current Evidence" : thread ? change?.change ?? (open.has(ref) ? "open" : "closed") : statuses.get(ref)?.status ?? change?.change,
      verdict: thread ? (change?.change ? undefined : latest.get(ref)?.ref) : statuses.get(ref)?.verdict,
    };
  });
}
