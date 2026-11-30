#!/usr/bin/env bash
# Forced command for the CI deploy key (T7.5, docs/setup/ORACLE.md §4). In ~deploy/.ssh/authorized_keys:
#   restrict,command="/opt/invoice/infra/prod/scripts/ssh-gate.sh" ssh-ed25519 AAAA... ci-deploy
# Whatever the client asks for arrives in SSH_ORIGINAL_COMMAND; only the lines below are run, with
# arguments checked here, never passed to a shell. `restrict` also turns off port forwarding,
# agent forwarding and the terminal, so the key can do these few things and nothing else.
#
#   deploy <40-char sha>   deploy.sh deploy <sha> (which also checks the sha is on origin/main)
#   rollback               deploy.sh rollback
#   status                 deploy.sh status
#   backup                 encrypted backup on stdout (infra/prod/backup/backup.sh)
#   idle-check             RAM/CPU check against Oracle's idle rule (idle-check.sh)
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
prod="$(cd "$here/.." && pwd)"
request="${SSH_ORIGINAL_COMMAND:-}"

if [[ "$request" =~ ^deploy\ ([0-9a-f]{40})$ ]]; then
  exec "$here/deploy.sh" deploy "${BASH_REMATCH[1]}"
fi
case "$request" in
  rollback) exec "$here/deploy.sh" rollback ;;
  status) exec "$here/deploy.sh" status ;;
  backup) exec "$prod/backup/backup.sh" ;;
  idle-check) exec "$here/idle-check.sh" ;;
  *) ;; # refused below
esac

# The refused text is not echoed back: it is attacker input, and the log line stays one line.
echo "ssh-gate: command refused" >&2
logger -t ssh-gate "refused a command (${#request} bytes)" 2>/dev/null || true
exit 126
