# Shared by deploy.sh, backup/backup.sh and backup/restore.sh (T7.5). Sourced, not run.
# Expects PROD_DIR (absolute path of infra/prod) to be set by the caller.

# docker compose for the production stack. IMAGE_TAG picks the images; when the caller has not
# set it, it is the version deploy.sh last started, so a backup or a status call over SSH uses
# the images already on the machine instead of looking for the `local` tag.
compose() {
  if [[ -z "${IMAGE_TAG:-}" && -s "$PROD_DIR/.deploy/current" ]]; then
    IMAGE_TAG="sha-$(cat "$PROD_DIR/.deploy/current")"
    export IMAGE_TAG
  fi
  docker compose --project-directory "$PROD_DIR" -f "$PROD_DIR/compose.prod.yaml" "$@"
}

# One deploy, rollback, backup or restore at a time on this machine. GitHub's concurrency groups
# only order runs of one workflow; this also covers a backup at 02:17 meeting a deploy, and a
# deploy started by hand. Waits up to LOCK_WAIT seconds (default 15 minutes), then gives up with
# exit 75 (EX_TEMPFAIL). The lock is released when the process exits.
take_lock() {
  mkdir -p "$PROD_DIR/.deploy"
  exec 9>"$PROD_DIR/.deploy/lock"
  if ! flock -w "${LOCK_WAIT:-900}" 9; then
    echo "busy: another deploy, rollback, backup or restore is running on this machine" >&2
    exit 75
  fi
}

# Exact row count of every table in the app schemas (public, and drizzle's migration journal),
# as "schema.table<TAB>count", sorted. Run as the superuser, so RLS does not hide any row.
# backup.sh stores it at dump time; restore.sh runs it again after restoring and compares.
# shellcheck disable=SC2034 # used by the scripts that source this file
COUNTS_SQL="
SELECT t.table_schema || '.' || t.table_name,
       (xpath('/row/c/text()', query_to_xml(
          format('SELECT count(*) AS c FROM %I.%I', t.table_schema, t.table_name),
          false, true, '')))[1]::text
FROM information_schema.tables t
WHERE t.table_schema IN ('public', 'drizzle') AND t.table_type = 'BASE TABLE'
ORDER BY 1"
