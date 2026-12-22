import { useEffect, useRef, useState } from "react";
import { API_PREFIX, getJson } from "../lib/api.js";
import type { Route } from "../lib/route.js";
import { Link } from "../lib/useRoute.js";

type Task = Extract<Route, { page: "task" }> & { run: number };
interface Entry {
  record: { ref: string; title: string; body: string; kind: string; author: string; round: number; stepId: number | null; status: string | null };
  state?: string;
  verdict?: string;
  related: string[];
  history?: { originalRefs: string[]; effectiveRefs: string[]; effectiveFromRound: number | null; change: string | null };
}

export function StatementInspector({ route, selected, reloadKey }: { route: Task; selected: string; reloadKey: string }) {
  const [entries, setEntries] = useState<Entry[]>();
  const [error, setError] = useState("");
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    let current = true;
    setError("");
    getJson<Entry[]>(`${API_PREFIX}/runs/${route.run}/statements`).then(
      rows => { if (current) setEntries(rows); },
      reason => { if (current) setError(String(reason)); },
    );
    return () => { current = false; };
  }, [route.run, reloadKey]);
  useEffect(() => { panel.current?.scrollIntoView?.({ block: "start" }); }, [selected, route.run]);
  const item = selected === "all" ? entries?.[0] : entries?.find(e => e.record.ref === selected);
  const link = (ref: string) => <Link to={{ ...route, statement: ref }}>{ref}</Link>;
  const byRef = new Map(entries?.map(e => [e.record.ref, e.record]));
  return <section className="task-section inspector" ref={panel}>
    <header><h3>Statements · Run {route.run}</h3><Link to={route}>Close inspector</Link></header>
    {error ? <p role="alert">{error}</p> : !entries ? <p>Loading statements…</p> : !entries.length ?
      <p>No statements were stored for this run.</p> :
      <div className="statement-columns">
        <nav aria-label="Stored statements">{entries.map(({record: r}) =>
          <Link key={r.ref} className={r.ref === item?.record.ref ? "selected" : ""} to={{ ...route, statement: r.ref }}>
            <strong>{r.ref} · {r.title}</strong>
            <small>{r.kind} · {r.author} · Round {r.round} · {r.stepId === null ? "No step" : "Step " + r.stepId}</small>
          </Link>)}</nav>
        {!item ? <p>This statement is unavailable in this run.</p> :
          <article>
            <h4>{item.record.ref} · {item.record.title}</h4>
            <p>{item.record.body}</p>
            {item.record.status && <p>Recorded verdict · {item.record.status}</p>}
            {item.state && <p><strong>Current state · {item.state}</strong>{item.verdict && <> · Decided by {link(item.verdict)}</>}</p>}
            {item.history && (item.history.change || !item.history.originalRefs.includes(item.record.ref)) &&
              <p>Original {item.history.originalRefs.map(r => <span key={r}>{link(r)} </span>)} · Effective {item.history.effectiveRefs.map(r => <span key={r}>{link(r)} </span>)}
              {item.history.effectiveFromRound && <> from round {item.history.effectiveFromRound}</>}</p>}
            {item.related.length > 0 && <><h4>Related statements</h4>
              <ol>{item.related.map(ref => {
                const r = byRef.get(ref)!;
                return <li key={ref}>{link(ref)} · Round {r.round} · {r.status ?? r.kind} · {r.title}</li>;
              })}</ol></>}
            <button type="button" onClick={() => {
              const target = document.getElementById(`evidence-${route.run}-${item.record.ref}`);
              if (target) { target.focus(); target.scrollIntoView({block: "center"}); }
              else panel.current?.querySelector("output")?.replaceChildren("No matching item in the loaded Evidence.");
            }}>Locate in Evidence</button>
            <output key={item.record.ref} />
            <details><summary>Stored JSON</summary><pre>{JSON.stringify(item.record, null, 2)}</pre></details>
          </article>}
      </div>}
  </section>;
}
