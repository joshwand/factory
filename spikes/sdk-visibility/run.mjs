// usage: node run.mjs <name> '<options json>' '<prompt>'  (sessions run with cwd = spike worktree)
import { query } from '@anthropic-ai/claude-agent-sdk';
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { homedir } from 'node:os';
const [name, optJson = '{}', prompt] = process.argv.slice(2);
const CWD = `${homedir()}/.factory/spike/worktrees/spike-r1`;
const SESS_DIR = `${homedir()}/.claude/sessions`;
const SAMPLE_MS = 2000;
mkdirSync('out', { recursive: true });
const info = JSON.parse(readFileSync(`${homedir()}/.vsagent/daemon.json`, 'utf8'));
let nextId = 1;
const rpc = (ws, method, params = {}) => new Promise((res) => {
  const id = nextId++;
  const h = (e) => { const m = JSON.parse(e.data); if (m.id === id) { ws.removeEventListener('message', h); res(m); } };
  ws.addEventListener('message', h);
  ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params }));
});
const ws = new WebSocket(`ws://127.0.0.1:${info.port}/rpc?token=${info.token}`);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
const samples = [];
let sid = null, stop = false;
const sample = async () => {
  const t = Date.now();
  const m = await rpc(ws, 'sessions.list', {});
  const all = m.result ?? [];
  const mine = all.filter((s) => (sid && s.id === sid) || JSON.stringify(s).includes('spike-r1'));
  const pf = {};
  for (const f of readdirSync(SESS_DIR)) if (f.endsWith('.json')) {
    try { const j = JSON.parse(readFileSync(`${SESS_DIR}/${f}`, 'utf8')); if (JSON.stringify(j).includes('spike-r1')) pf[f] = j; } catch {}
  }
  let ps = '';
  try { ps = execSync(`ps -axo pid,ppid,command | grep -- "stream-json" | grep -v grep | cut -c1-220`).toString(); } catch {}
  samples.push({ t, total: all.length, err: m.error, mine, pidFiles: pf, ps });
};
const loop = (async () => { while (!stop) { await sample(); await new Promise((r) => setTimeout(r, SAMPLE_MS)); } })();
// Fast sampler: direct children of this node process and their ~/.claude/sessions/<pid>.json
const fast = [];
const fastLoop = (async () => {
  while (!stop) {
    const t = Date.now();
    let kids = '';
    try { kids = execSync(`ps -axo pid,ppid,etime,command | awk '$2==${process.pid}' | cut -c1-260`).toString(); } catch {}
    const files = {};
    for (const line of kids.split('\n').filter(Boolean)) {
      const pid = line.trim().split(/\s+/)[0];
      try { files[pid] = JSON.parse(readFileSync(`${SESS_DIR}/${pid}.json`, 'utf8')); } catch {}
    }
    fast.push({ t, kids, files });
    await new Promise((r) => setTimeout(r, 700));
  }
})();
const msgs = [];
const opts = { cwd: CWD, model: 'haiku', permissionMode: 'bypassPermissions', allowDangerouslySkipPermissions: true, settingSources: ['project', 'user'], ...JSON.parse(optJson) };
if (opts.settingSources === null) delete opts.settingSources; // null means "omit the option"
const t0 = Date.now();
try {
  for await (const m of query({ prompt, options: opts })) {
    msgs.push(m);
    if (m.session_id) sid = m.session_id;
  }
} catch (e) { msgs.push({ thrown: String(e) }); }
const endT = Date.now();
await new Promise((r) => setTimeout(r, 3000));
let psAfter = '';
try { psAfter = execSync(`ps -axo pid,ppid,command | grep -- "stream-json" | grep -v grep | cut -c1-220`).toString(); } catch {}
await sample();
stop = true; await loop; await fastLoop;
ws.close();
writeFileSync(`out/${name}.json`, JSON.stringify({ sid, opts, t0, endT, msgs, samples, fast, psAfter }, null, 1));
const r = msgs.find((m) => m.type === 'result');
console.log(name, 'sid', sid, 'samples', samples.length, 'ms', endT - t0);
console.log('result', JSON.stringify(r)?.slice(0, 1500));
console.log('psAfter', psAfter || '(none)');
process.exit(0);
