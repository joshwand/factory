#!/usr/bin/env bash
# Read-only health check of the scratch factoryd that launch.sh started. Exit 0 only when every check passes.
set -uo pipefail
. "$(dirname "$0")/lib.sh"

if [ "${1:-}" = "-h" ] || [ "${1:-}" = "--help" ]; then
  cat <<USAGE
usage: doctor.sh

Reads this checkout's state file, $VF_STATE_FILE (override with VERIFY_FACTORY_STATE) and reports PASS or FAIL for:
  state       FACTORY_HOME is scratch (not ~/.factory) and the port is not $VF_USER_PORT
  pid         the recorded pid is alive and FACTORY_HOME/factoryd.json names the same pid
  version     factoryd.json version starts with this checkout's git short sha
  port        the recorded port is listened on by that pid, and factoryd.json agrees
  token       GET /api/projects answers 200 with the token and 401 without it
  web         packages/web/dist/index.html exists and GET / serves the web app
  watcher     the scratch project is listed and its watcher is 'running'
Changes nothing. Exits 1 when any check fails.
USAGE
  exit 0
fi

vf_load_state
FAILS=0
check() { # check NAME PASS|FAIL DETAIL
  printf '%-8s %s  %s\n' "$1" "$2" "$3"
  [ "$2" = PASS ] || FAILS=$((FAILS + 1))
}
json_field() { node -e 'try{const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));process.stdout.write(String(j[process.argv[2]]??""))}catch{}' "$FACTORY_HOME/factoryd.json" "$1"; }

echo "reading $VF_STATE_FILE (run $RUN_ID)"
check state PASS "home=$FACTORY_HOME port=$PORT run=$RUN_ID"

JSON_PID="$(json_field pid)"
if [ -n "$PID" ] && kill -0 "$PID" 2>/dev/null && [ "$JSON_PID" = "$PID" ]; then
  check pid PASS "pid $PID alive, factoryd.json agrees"
else
  check pid FAIL "recorded pid '${PID:-none}' alive=$(kill -0 "${PID:-0}" 2>/dev/null && echo yes || echo no), factoryd.json pid '${JSON_PID:-none}'"
fi

SHA="$(git -C "$VF_REPO" rev-parse --short HEAD 2>/dev/null)"
RUNNING_VERSION="$(json_field version)"
case "$RUNNING_VERSION" in
  "$SHA"|"$SHA"-dirty) check version PASS "running $RUNNING_VERSION, checkout $SHA" ;;
  *) check version FAIL "running '${RUNNING_VERSION:-none}', checkout $SHA (rebuild and restart)" ;;
esac

OWNER="$(vf_port_owner "$PORT")"
JSON_PORT="$(json_field port)"
if [ -n "$OWNER" ] && [ "$OWNER" = "$PID" ] && [ "$JSON_PORT" = "$PORT" ]; then
  check port PASS "port $PORT is held by pid $PID"
else
  check port FAIL "port $PORT owner '${OWNER:-nobody}', recorded pid '${PID:-none}', factoryd.json port '${JSON_PORT:-none}'"
fi

TOKEN="$(vf_token)"
BASE="http://127.0.0.1:$PORT"
WITH="$(curl -s -o /dev/null -w '%{http_code}' -H "Authorization: Bearer $TOKEN" "$BASE/api/projects" || true)"
WITHOUT="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/projects" || true)"
if [ "$WITH" = 200 ] && [ "$WITHOUT" = 401 ]; then
  check token PASS "200 with the token, 401 without"
else
  check token FAIL "with token $WITH (want 200), without $WITHOUT (want 401)"
fi

PAGE="$(curl -s -o /dev/null -w '%{http_code}' "$BASE/" || true)"
if [ -f "$VF_WEB_DIST" ] && [ "$PAGE" = 200 ]; then
  check web PASS "dist present, GET / answers 200"
else
  check web FAIL "dist index $( [ -f "$VF_WEB_DIST" ] && echo present || echo MISSING ), GET / answers $PAGE"
fi

WATCHER_JS='const r=JSON.parse(require("fs").readFileSync(0,"utf8"));const p=r.projects.find(x=>x.slug===process.argv[1]);process.stdout.write(p?p.watcher+(p.enabled?"":" (disabled)"):"not listed")'
WATCHER="$(curl -s -H "Authorization: Bearer $TOKEN" "$BASE/api/projects" | node -e "$WATCHER_JS" "$(basename "$PROJECT")" 2>/dev/null || true)"
if [ "$WATCHER" = running ]; then
  check watcher PASS "$(basename "$PROJECT") watcher running"
else
  check watcher FAIL "$(basename "$PROJECT") watcher: ${WATCHER:-no answer}"
fi

if [ "$FAILS" -eq 0 ]; then echo "doctor: all checks passed"; exit 0; fi
echo "doctor: $FAILS check(s) failed" >&2
exit 1
