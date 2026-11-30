#!/usr/bin/env bash
# Daily check against Oracle's idle rule for Always Free VMs (T7.5, docs/setup/ORACLE.md §8).
# Oracle may reclaim an A1 VM when, over 7 days, CPU p95 < 20%, network < 20% AND memory < 20%.
# A read-only demo is almost idle on CPU and network, so memory is what keeps the VM: the fixed
# Keycloak heap holds it near 23% (T4.7). This check fails (exit 1) when memory in use is under
# MIN_RAM_PCT, so the daily workflow (.github/workflows/backup.yml) turns red and GitHub emails.
#
# CPU: each run stores the cumulative /proc/stat counters; the busy share since the previous run
# is kept for 7 runs. Their average is printed as a warning when under 20%. It is not a failure:
# for this demo a low CPU is expected, and memory alone is enough to stay out of the rule. (A
# 7-day average >= 20% would mean p95 >= 20% too; a lower average says nothing about p95.)
#
# PROC_DIR and STATE_DIR exist for the tests; on the server both keep their defaults.
set -euo pipefail

MIN_RAM_PCT="${MIN_RAM_PCT:-22}"
PROC_DIR="${PROC_DIR:-/proc}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATE_DIR="${STATE_DIR:-$here/../.deploy}"
mkdir -p "$STATE_DIR"

read -r total available < <(awk '
  /^MemTotal:/ { t = $2 }
  /^MemAvailable:/ { a = $2 }
  END { print t, a }' "$PROC_DIR/meminfo")
if [[ -z "$total" || -z "$available" || "$total" -le 0 ]]; then
  echo "idle-check: cannot read MemTotal/MemAvailable" >&2
  exit 2
fi
ram_pct=$(( (total - available) * 100 / total ))

# "cpu" line: user nice system idle iowait irq softirq steal ...; idle time = idle + iowait.
read -r busy all < <(awk '/^cpu / {
  s = 0; for (i = 2; i <= NF; i++) s += $i
  print s - $5 - $6, s }' "$PROC_DIR/stat")

cpu_line="cpu: first sample stored, average from the next run"
if [[ -f "$STATE_DIR/cpu-last" ]]; then
  read -r last_busy last_all <"$STATE_DIR/cpu-last"
  delta=$(( all - last_all ))
  if (( delta > 0 )); then
    echo $(( (busy - last_busy) * 100 / delta )) >>"$STATE_DIR/cpu-history"
    tail -n 7 "$STATE_DIR/cpu-history" >"$STATE_DIR/cpu-history.tmp"
    mv "$STATE_DIR/cpu-history.tmp" "$STATE_DIR/cpu-history"
    avg=$(awk '{ s += $1 } END { printf "%d", s / NR }' "$STATE_DIR/cpu-history")
    runs=$(wc -l <"$STATE_DIR/cpu-history")
    cpu_line="cpu: ${avg}% average over the last ${runs} run(s)"
    (( avg < 20 )) && cpu_line="$cpu_line (WARN under 20%; memory keeps the VM)"
  fi
fi
echo "$busy $all" >"$STATE_DIR/cpu-last"

echo "ram: ${ram_pct}% in use (minimum ${MIN_RAM_PCT}%)"
echo "$cpu_line"
if (( ram_pct < MIN_RAM_PCT )); then
  echo "idle-check: FAIL memory ${ram_pct}% < ${MIN_RAM_PCT}%: the VM can be reclaimed as idle" >&2
  exit 1
fi
