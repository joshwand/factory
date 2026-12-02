// Stands in for `factory start` in the detach and restart tests. Named factoryd.js so `ps`
// shows a factoryd command line. It writes FACTORY_HOME/factoryd.json for its own pid with
// a port and token, answers GET /api/projects when given the bearer token, prints its
// environment markers to stdout, and on SIGTERM removes factoryd.json and exits 0.
// FIXTURE_MODE=exit exits at once with code 3; FIXTURE_MODE=hang never writes a port;
// FIXTURE_MODE=mute writes a port but never answers requests.
import { renameSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";

const home = process.env.FACTORY_HOME;
const file = path.join(home, "factoryd.json");
const version = process.env.FIXTURE_VERSION ?? "fixture";
const token = `fixture-token-${process.pid}`;
const startedAt = new Date().toISOString();

process.stdout.write(`fixture factoryd pid=${process.pid} detached=${process.env.FACTORY_DETACHED} asdf=${process.env.ASDF_NODEJS_VERSION}\n`);
if (process.env.FIXTURE_MODE === "exit") {
  process.stderr.write("fixture failing on purpose\n");
  process.exit(3);
}

function writeInstance(info) {
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(info), { mode: 0o600 });
  renameSync(temp, file);
}

writeInstance({ pid: process.pid, version, startedAt });
if (process.env.FIXTURE_MODE === "hang") {
  setInterval(() => {}, 1000);
} else {
  const server = createServer((req, res) => {
    if (process.env.FIXTURE_MODE === "mute") return;
    const ok = req.url === "/api/projects" && req.headers.authorization === `Bearer ${token}`;
    res.writeHead(ok ? 200 : 401, { "Content-Type": "application/json" });
    res.end(ok ? "[]" : "{}");
  });
  server.listen(0, "127.0.0.1", () => {
    writeInstance({ pid: process.pid, version, startedAt, port: server.address().port, token });
  });
}

process.once("SIGTERM", () => {
  rmSync(file, { force: true });
  process.exit(0);
});
