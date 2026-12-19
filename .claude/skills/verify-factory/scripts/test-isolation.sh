#!/usr/bin/env bash
# Regression test for verify-factory run isolation. Spends nothing: no daemon, no agent. Uses a temp VERIFY_FACTORY_BASE.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PARALLEL_PICKS=8
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
FAILS=0
ok() { echo "PASS  $1"; }
bad() { echo "FAIL  $1"; FAILS=$((FAILS + 1)); }
expect_eq() { if [ "$2" = "$3" ]; then ok "$1"; else bad "$1 (got '$2', want '$3')"; fi; }
expect_ne() { if [ "$2" != "$3" ] && [ -n "$2" ]; then ok "$1"; else bad "$1 ('$2' vs '$3')"; fi; }

export VERIFY_FACTORY_BASE="$TMP/base"
unset VERIFY_FACTORY_STATE
state_for() { # state_for DIR: state file the scripts in checkout DIR compute
  (cd "$1" && bash "$1/.claude/skills/verify-factory/scripts/state-path.sh")
}

# Two throwaway git checkouts that each carry a copy of the scripts.
for n in a b; do
  d="$TMP/work/$n"
  mkdir -p "$d/.claude/skills/verify-factory" && git -C "$d" init -q
  cp -R "$HERE" "$d/.claude/skills/verify-factory/scripts"
done
A="$(cd "$TMP/work/a" && pwd -P)"; B="$(cd "$TMP/work/b" && pwd -P)"

SA="$(state_for "$A")"; SB="$(state_for "$B")"
expect_ne "different checkouts get different state files" "$SA" "$SB"
expect_eq "same checkout gets the same state file" "$(state_for "$A")" "$SA"
expect_eq "subdirectory of a checkout finds the same state file" "$(mkdir -p "$A/sub" && cd "$A/sub" && bash "$A/.claude/skills/verify-factory/scripts/state-path.sh")" "$SA"
case "$SA" in "$VERIFY_FACTORY_BASE"/state/*) ok "state file lives under VERIFY_FACTORY_BASE/state" ;; *) bad "state file $SA not under base" ;; esac
expect_eq "explicit VERIFY_FACTORY_STATE wins" "$(VERIFY_FACTORY_STATE=/x/y.env state_for "$A")" "/x/y.env"

# drive.py must compute the same path as the shell.
if command -v python3 >/dev/null; then
  PYOUT="$(cd "$A" && python3 -c "
import importlib.util,sys
sys.argv=['drive.py']
spec=importlib.util.spec_from_file_location('drive','$A/.claude/skills/verify-factory/scripts/drive.py')
m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m); print(m.STATE_FILE)" 2>&1 | tail -n1)"
  expect_eq "drive.py and lib.sh agree on the state file" "$PYOUT" "$SA"
fi

# Parallel picks under the launch lock return distinct ports, and each one is recorded as taken the way launch.sh does.
mkdir -p "$VERIFY_FACTORY_BASE/state"
pick() {
  . "$HERE/lib.sh"
  vf_lock_launch
  p="$(vf_pick_port)"
  printf "PORT='%s'\n" "$p" >"$VF_BASE/$VF_STATE_DIR_NAME/pick-$1.env"
  vf_unlock_launch
  echo "$p"
}
for i in $(seq 1 "$PARALLEL_PICKS"); do pick "$i" >"$TMP/pick-$i.out" & done
wait
PORTS="$(cat "$TMP"/pick-*.out | sort)"
expect_eq "$PARALLEL_PICKS parallel picks return $PARALLEL_PICKS ports" "$(echo "$PORTS" | wc -l | tr -d ' ')" "$PARALLEL_PICKS"
expect_eq "parallel picks are distinct" "$(echo "$PORTS" | sort -u | wc -l | tr -d ' ')" "$PARALLEL_PICKS"
BAD="$(echo "$PORTS" | awk '$1==4747 || $1<4800 || $1>4999')"
expect_eq "picked ports are in 4800-4999 and not 4747" "$BAD" ""
[ ! -e "$VERIFY_FACTORY_BASE/locks/launch.lock" ] && [ ! -L "$VERIFY_FACTORY_BASE/locks/launch.lock" ] && ok "launch lock released" || bad "launch lock left behind"

# A lock left by a SIGKILLed holder is broken; a lock held by a live process is respected.
LOCK="$VERIFY_FACTORY_BASE/locks/launch.lock"
bash -c ". \"$HERE/lib.sh\"; vf_lock_launch; exec sleep 60" & HOLDER=$!
sleep 1
expect_eq "lock names its holder's pid" "$(readlink "$LOCK")" "$HOLDER"
bash -c ". \"$HERE/lib.sh\"; VF_LOCK_TIMEOUT_S=2; vf_lock_launch" >/dev/null 2>&1 && bad "live holder's lock was taken" || ok "lock held by a live process is not broken"
kill -9 "$HOLDER" 2>/dev/null; wait "$HOLDER" 2>/dev/null
[ -L "$LOCK" ] && ok "SIGKILL left the lock behind" || bad "expected a leftover lock"
bash -c ". \"$HERE/lib.sh\"; VF_LOCK_TIMEOUT_S=5; vf_lock_launch; echo got" 2>"$TMP/stale.err" | grep -q got && ok "stale lock from a killed holder is broken and re-taken" || bad "stale lock not recovered"
grep -q "stale launch lock" "$TMP/stale.err" && ok "stale lock removal is reported" || bad "no stale lock message"
[ ! -L "$LOCK" ] && ok "lock released after recovery" || bad "lock left after recovery"

# screenshots.sh and the fixture loader refuse the user's own home and port before they start or write anything.
SHOTS="$HERE/screenshots.sh"
OUT="$(FACTORY_HOME="$HOME/.factory" bash "$SHOTS" 2>&1)"; RC=$?
[ "$RC" -ne 0 ] && echo "$OUT" | grep -q "refusing" && ok "screenshots.sh refuses FACTORY_HOME=~/.factory" || bad "screenshots.sh with FACTORY_HOME=~/.factory: rc $RC: $OUT"
OUT="$(FACTORY_PORT=4747 bash "$SHOTS" 2>&1)"; RC=$?
[ "$RC" -ne 0 ] && echo "$OUT" | grep -q "refusing" && ok "screenshots.sh refuses FACTORY_PORT=4747" || bad "screenshots.sh with FACTORY_PORT=4747: rc $RC: $OUT"
ls "$VERIFY_FACTORY_BASE/runs" 2>/dev/null | grep -q . && bad "a refused screenshots.sh created a scratch run" || ok "a refused screenshots.sh created no scratch run"
grep -q 'export VERIFY_FACTORY_STATE=' "$HERE/screenshots.sh" && grep -q 'export VERIFY_FACTORY_STATE=' "$HERE/record-fixture.sh" && ok "screenshots.sh and record-fixture.sh use a state file of their own" || bad "a refresh script shares the checkout's state file"
FIXTURE_CLI="$HERE/../../../../packages/daemon/dist/fixture-cli.js"
if [ -f "$FIXTURE_CLI" ] && command -v node >/dev/null; then
  OUT="$(node "$FIXTURE_CLI" load --home "$HOME/.factory" --project /nonexistent --fixture /nonexistent 2>&1)"; RC=$?
  [ "$RC" -ne 0 ] && echo "$OUT" | grep -q "own factory home" && ok "fixture loader refuses ~/.factory" || bad "fixture loader with ~/.factory: rc $RC: $OUT"
  OUT="$(node "$FIXTURE_CLI" export --home "$HOME/.factory" --project /nonexistent --out "$TMP/never" 2>&1)"; RC=$?
  [ "$RC" -ne 0 ] && echo "$OUT" | grep -q "own factory home" && [ ! -e "$TMP/never" ] && ok "fixture export refuses ~/.factory" || bad "fixture export with ~/.factory: rc $RC: $OUT"
fi

[ "$FAILS" -eq 0 ] && { echo "all passed"; exit 0; }
echo "$FAILS failed"; exit 1
