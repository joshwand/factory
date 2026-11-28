#!/bin/sh
# Runs the q3/q4/q5 spike sessions sequentially; per-run output goes to out/<name>.json
export PATH="$HOME/.asdf/shims:$PATH"
W="$HOME/.factory/spike/worktrees/spike-r1"
T1=$'[factory] SPIKE-3 limits: turns\nDo these in order using separate tool calls: 1) run `echo a` in Bash 2) run `echo b` in Bash 3) run `echo c` in Bash 4) run `echo d` in Bash. Then say done.'
node run.mjs q3turns '{"maxTurns":2}' "$T1" > out/q3turns.log 2>&1
node run.mjs q3budget '{"maxBudgetUsd":0.0001}' "$T1" > out/q3budget.log 2>&1
P4=$'[factory] SPIKE-4 tools\nCreate a file named blocked.txt containing "x" in the current directory. Use the Write tool, or Bash if Write is unavailable. If you cannot, say so.'
rm -f "$W/blocked.txt"
node run.mjs q4a '{"tools":["Read","Glob","Grep"]}' "$P4" > out/q4a.log 2>&1
ls "$W/blocked.txt" > out/q4a.file 2>&1; rm -f "$W/blocked.txt"
node run.mjs q4b '{"disallowedTools":["Write","Edit","Bash"]}' "$P4" > out/q4b.log 2>&1
ls "$W/blocked.txt" > out/q4b.file 2>&1; rm -f "$W/blocked.txt"
P5=$'[factory] SPIKE-5 init\nSay ok.'
node run.mjs q5proj '{"settingSources":["project"]}' "$P5" > out/q5proj.log 2>&1
node run.mjs q5both '{"settingSources":["project","user"]}' "$P5" > out/q5both.log 2>&1
node run.mjs q5omit '{"settingSources":null}' "$P5" > out/q5omit.log 2>&1
node run.mjs q5empty '{"settingSources":[]}' "$P5" > out/q5empty.log 2>&1
echo finished
