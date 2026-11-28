// Q6: `claude -p` in the spike worktree; watch its pid file and vsagent sessions.list (read only)
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
const CLAUDE = `${homedir()}/.local/bin/claude`;
const CWD = `${homedir()}/.factory/spike/worktrees/spike-r1`;
const info = JSON.parse(readFileSync(`${homedir()}/.vsagent/daemon.json`, 'utf8'));
const ws = new WebSocket(`ws://127.0.0.1:${info.port}/rpc?token=${info.token}`);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let nid = 1;
const rpc = (method) => new Promise((res) => {
  const id = nid++;
  const h = (e) => { const m = JSON.parse(e.data); if (m.id === id) { ws.removeEventListener('message', h); res(m); } };
  ws.addEventListener('message', h);
  ws.send(JSON.stringify({ jsonrpc: '2.0', id, method, params: {} }));
});
const child = spawn(CLAUDE, ['-p', '--model', 'haiku', '--permission-mode', 'bypassPermissions', '--output-format', 'json',
  '[factory] SPIKE-6 cli: run `sleep 8` in Bash then say done'], { cwd: CWD, stdio: ['ignore', 'pipe', 'pipe'] });
let out = '';
child.stdout.on('data', (d) => (out += d));
let done = false;
child.on('exit', () => (done = true));
const t0 = Date.now();
let pidFile = null;
const poll = (async () => {
  while (!done) {
    try { const j = JSON.parse(readFileSync(`${homedir()}/.claude/sessions/${child.pid}.json`, 'utf8')); pidFile = { t: Date.now() - t0, ...j }; } catch {}
    await new Promise((r) => setTimeout(r, 700));
  }
})();
const lists = [];
while (!done) {
  const m = await rpc('sessions.list');
  const sid = pidFile?.sessionId;
  lists.push({ t: Date.now() - t0, hit: (m.result ?? []).filter((s) => (sid && s.sessionId === sid) || JSON.stringify(s).includes('SPIKE-6')).map((s) => ({ id: s.sessionId, status: s.status, liveness: s.liveness, title: s.title, wt: s.worktreePath })) });
}
await poll;
const after = await rpc('sessions.list');
lists.push({ t: Date.now() - t0, afterExit: (after.result ?? []).filter((s) => JSON.stringify(s).includes('SPIKE-6')).map((s) => ({ id: s.sessionId, status: s.status, liveness: s.liveness, title: s.title })) });
console.log('claude pid', child.pid);
console.log('pidFile', JSON.stringify(pidFile));
console.log('lists', JSON.stringify(lists));
console.log('stdout', out.slice(0, 600));
process.exit(0);
