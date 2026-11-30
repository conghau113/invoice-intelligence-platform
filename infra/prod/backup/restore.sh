#!/usr/bin/env bash
# Restores a backup made by backup.sh into an EMPTY stack (T7.5, docs/setup/ORACLE.md §9-10).
#   IMAGE_TAG=sha-<commit> infra/prod/backup/restore.sh <backup.tar.gz.age> <age identity file>
# IMAGE_TAG: the api image used to unpack the files (any recent one; on a new machine take the
# commit you are about to deploy). The identity file is the PRIVATE key; it is only read by age.
#
# Steps, each one checked:
#   1. decrypt and unpack into a private temporary folder; sha256 of the dump and the files must
#      match the manifest (a damaged or swapped download stops here)
#   2. start Postgres only. The database must have no tables yet: restoring onto data would mix
#      two states, so a database that is not empty is refused
#   3. create the runtime role invoice_app as invoice_owner (roles are not in a dump; the init
#      script already made invoice_owner and keycloak). Its password is set by migrate afterwards
#   4. pg_restore in ONE transaction, stopping at the first error: all or nothing
#   5. rows per table must equal counts.tsv from the backup
#   6. unpack the stored documents into the `appdata` volume
# Then start the stack (`compose up`): migrate sets the passwords and applies any migration that
# is newer than the backup (expand/contract keeps that safe).
set -euo pipefail

main() {
  local here archive identity tables
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  PROD_DIR="$(cd "$here/.." && pwd)"
  # shellcheck source=../scripts/lib.sh
  source "$PROD_DIR/scripts/lib.sh"

  archive="${1:-}"
  identity="${2:-}"
  if [[ ! -f "$archive" || ! -f "$identity" ]]; then
    echo "usage: IMAGE_TAG=sha-<commit> restore.sh <backup.tar.gz.age> <age identity file>" >&2
    return 2
  fi
  if [[ -z "${IMAGE_TAG:-}" && ! -s "$PROD_DIR/.deploy/current" ]]; then
    echo "restore: set IMAGE_TAG=sha-<commit> (no deployed version recorded on this machine)" >&2
    return 2
  fi
  command -v age >/dev/null || { echo "restore: age is not installed" >&2; return 1; }

  take_lock

  # Global, not local: the EXIT trap runs after main has returned.
  work="$(mktemp -d)"
  chmod 700 "$work"
  trap 'rm -rf "$work"' EXIT

  log "1/6 decrypt and verify"
  age --decrypt --identity "$identity" "$archive" | tar -C "$work" -xzf -
  grep -E '^[0-9a-f]{64}  ' "$work/manifest.txt" | (cd "$work" && sha256sum --check --quiet --strict)
  grep -E '^(created_at|deployed)=' "$work/manifest.txt" | sed 's/^/restore:     /'

  log "2/6 postgres, empty database"
  compose up -d --wait postgres
  tables="$(psql_super -At -c "SELECT count(*) FROM information_schema.tables
    WHERE table_schema IN ('public', 'drizzle')")"
  if [[ "$tables" != "0" ]]; then
    echo "restore: database invoice already has $tables tables; restore needs an empty one" >&2
    return 1
  fi

  log "3/6 role invoice_app"
  # Created AS invoice_owner, exactly like migration 0001 on a fresh install. Since PostgreSQL 16
  # a CREATEROLE role may change only roles it has ADMIN OPTION on, which only their creator gets:
  # created by `postgres`, the migrate step (as invoice_owner) fails on ALTER ROLE ... PASSWORD
  # ("permission denied to alter role", found in the T7.5 rebuild drill).
  psql_super -q -c "SET ROLE invoice_owner" -c "DO \$\$ BEGIN
    IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'invoice_app') THEN
      CREATE ROLE invoice_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE;
    END IF; END \$\$"

  # The init script already created extension `vector` in this empty database; pg_dump writes
  # CREATE EXTENSION IF NOT EXISTS, so that is not a conflict.
  log "4/6 pg_restore (single transaction)"
  compose exec -T postgres pg_restore -U postgres -d invoice --single-transaction --exit-on-error \
    <"$work/invoice.dump"

  log "5/6 row counts"
  if ! diff -u "$work/counts.tsv" <(psql_super -At -F $'\t' -c "$COUNTS_SQL") >&2; then
    echo "restore: row counts differ from the backup (see diff above)" >&2
    return 1
  fi
  echo "restore:     $(wc -l <"$work/counts.tsv") tables, counts match" >&2

  log "6/6 files"
  # demo-import mounts the appdata volume read-write and runs as the image's user `node`.
  compose run --rm --no-deps -T --entrypoint tar demo-import -C /data -xf - <"$work/files.tar"
  echo "restore:     $(tar -tf "$work/files.tar" | grep -cv '/$') files" >&2

  log "done; next: docker compose -f compose.prod.yaml up -d --wait"
}

log() { echo "restore: $*" >&2; }

psql_super() {
  compose exec -T postgres psql -U postgres -d invoice -v ON_ERROR_STOP=1 "$@"
}

main "$@"
exit $?
