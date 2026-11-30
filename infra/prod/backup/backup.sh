#!/usr/bin/env bash
# Daily backup of the demo (T7.5, docs/setup/ORACLE.md §9). Writes ONE age-encrypted archive to
# stdout and nothing else there (messages go to stderr), so the caller decides where it goes:
#   .github/workflows/backup.yml    ssh ... backup > backup.tar.gz.age, then a GitHub Release asset
#   by hand on the server           infra/prod/backup/backup.sh > /some/where/backup.tar.gz.age
#
# The plaintext never leaves this machine: it is encrypted here to the PUBLIC key(s) in
# recipients.txt. The private key is kept off the server and out of the repo; only restore.sh
# needs it.
#
# Inside the archive:
#   invoice.dump    pg_dump -Fc of the `invoice` database (tables, data, RLS policies, grants and
#                   the drizzle migration journal; roles are not in a dump, restore.sh makes them)
#   files.tar       the stored documents (volume `appdata`, StoragePort's local disk)
#   counts.tsv      rows per table at dump time; restore.sh compares them after restoring
#   manifest.txt    time, deployed commit, sha256 of invoice.dump and files.tar
# The `keycloak` database is not backed up: the realm is imported from the repository
# (infra/prod/keycloak/realm-invoice.json) into an empty database, demo users included.
set -euo pipefail

main() {
  local here recipients
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  PROD_DIR="$(cd "$here/.." && pwd)"
  # shellcheck source=../scripts/lib.sh
  source "$PROD_DIR/scripts/lib.sh"

  # AGE_RECIPIENTS_FILE: for rehearsals with a throw-away key. Over SSH it cannot be set (the
  # forced command gets no client environment), so the server always uses recipients.txt.
  recipients="${AGE_RECIPIENTS_FILE:-$here/recipients.txt}"
  if [[ ! -s "$recipients" ]]; then
    echo "backup: $recipients (age public key) is missing" >&2
    return 1
  fi
  command -v age >/dev/null || { echo "backup: age is not installed" >&2; return 1; }
  # Fail before the dump, not after it: a recipients file with comments only has no key.
  if ! age --encrypt --recipients-file "$recipients" </dev/null >/dev/null; then
    echo "backup: no usable age public key in $recipients" >&2
    return 1
  fi
  # Refuse to write binary to a terminal (and so to someone's screen) by mistake.
  if [[ -t 1 ]]; then
    echo "backup: stdout is a terminal; redirect it to a file" >&2
    return 2
  fi

  # Not during a deploy: the checkout would change compose.prod.yaml under the running steps.
  take_lock

  # Global, not local: the EXIT trap runs after main has returned.
  work="$(mktemp -d)"
  chmod 700 "$work"
  trap 'rm -rf "$work"' EXIT

  echo "backup: pg_dump invoice" >&2
  compose exec -T postgres pg_dump -U postgres -d invoice -Fc >"$work/invoice.dump"
  # Counted right after the dump, not inside its snapshot: on the read-only demo nothing writes
  # in between. On a writable stack a row written between the two would make restore.sh step 5
  # report a difference (a false alarm, never a silent one).
  compose exec -T postgres psql -U postgres -d invoice -v ON_ERROR_STOP=1 -At -F $'\t' \
    -c "$COUNTS_SQL" >"$work/counts.tsv"

  echo "backup: files" >&2
  compose run --rm --no-deps -T --entrypoint tar api -C /data -cf - . >"$work/files.tar"

  {
    echo "created_at=$(date -u +%FT%TZ)"
    echo "deployed=$(cat "$PROD_DIR/.deploy/current" 2>/dev/null || echo unknown)"
    (cd "$work" && sha256sum invoice.dump files.tar)
  } >"$work/manifest.txt"

  echo "backup: $(wc -l <"$work/counts.tsv") tables, encrypting" >&2
  tar -C "$work" -czf - manifest.txt counts.tsv invoice.dump files.tar |
    age --encrypt --recipients-file "$recipients"
}

main "$@"
exit $?
