// usage: node show.mjs <name>  - prints the timeline recorded by run.mjs
import { readFileSync } from 'node:fs';
const d = JSON.parse(readFileSync(`out/${process.argv[2]}.json`));
console.log(d.msgs.map((m) => m.type + '/' + (m.subtype || '')).join(' '));
for (const f of d.fast) {
  const k = f.kids.split('\n').filter(Boolean).map((l) => l.slice(0, 140));
  console.log((f.t - d.t0) + 'ms', JSON.stringify(k), Object.keys(f.files).length ? JSON.stringify(f.files) : '');
}
for (const s of d.samples) console.log('LIST', s.t - d.t0, 'ms', JSON.stringify(s.mine.map((x) => ({ id: x.sessionId, status: x.status, liveness: x.liveness, title: x.title }))));
