#!/usr/bin/env bash
# Deploys one commit of main to this machine, or goes back to the previous one (T7.5).
# Runbook: docs/setup/ORACLE.md §6. Called by .github/workflows/deploy.yml through ssh-gate.sh,
# or by hand on the server:
#   infra/prod/scripts/deploy.sh deploy <40-char commit sha>
#   infra/prod/scripts/deploy.sh rollback
#   infra/prod/scripts/deploy.sh status
#
# Order of a deploy (expand/contract, docs/setup/ORACLE.md §7):
#   1. check out the commit (compose file, Caddyfile and realm travel with the code)
#   2. pull its images from GHCR (built by CI for amd64 and arm64, tag sha-<commit>)
#   3. run the migrations with the NEW image as a step of their own, while the OLD app still
#      serves. A failed migration stops here: nothing else has changed.
#   4. start the AI service first, then the rest: the API maps the AI's error codes, so a new code
#      must exist on the AI side before the API that expects it (Phát sinh T3.9)
#   5. if the new version does not become healthy, start the previous one again. There are no
#      down migrations: expand/contract keeps the new schema usable by the previous version.
#
# Everything is inside main(): bash reads a script while it runs, and step 1 replaces this file.
set -euo pipefail

# How far back on main a deploy may go: the newest commits only, so a stolen key cannot bring back
# an old release with a known hole. A bad release goes back with `rollback`, not with an old sha.
DEPLOY_WINDOW=20

main() {
  local here action="${1:-}"
  here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
  root="$(cd "$here/../../.." && pwd)"
  PROD_DIR="$root/infra/prod"
  state="$PROD_DIR/.deploy"
  # shellcheck source=lib.sh
  source "$here/lib.sh"

  case "$action" in
    deploy | rollback | status) ;;
    *)
      echo "usage: deploy.sh deploy <sha> | rollback | status" >&2
      return 2
      ;;
  esac
  mkdir -p "$state"
  # One deploy, rollback, backup or restore at a time on this machine (lib.sh).
  [[ "$action" == status ]] || take_lock
  case "$action" in
    deploy) deploy "${2:-}" ;;
    rollback) rollback ;;
    *) status ;;
  esac
}

log() { echo "$(date -u +%FT%TZ) deploy: $*"; }

checkout() {
  local sha="$1"
  git -C "$root" checkout --quiet --detach "$sha"
}

# Explicit `|| return 1`: called as an `if` condition, where bash ignores `set -e`.
start_version() {
  local sha="$1"
  export IMAGE_TAG="sha-$sha"
  compose up -d --wait --no-deps ai || return 1
  compose up -d --wait --remove-orphans || return 1
}

# Puts the tree back on the running version after a failed step, so the compose file on disk
# always belongs to what runs (backup.sh and status read it). Nothing to go back to on a first
# deploy.
back_to() {
  local sha="$1"
  [[ -z "$sha" ]] && return 0
  checkout "$sha"
}

deploy() {
  local sha="$1" previous=""
  if [[ ! "$sha" =~ ^[0-9a-f]{40}$ ]]; then
    echo "deploy: need a full 40-character commit sha" >&2
    return 2
  fi
  [[ -s "$state/current" ]] && previous="$(cat "$state/current")"
  if [[ "$sha" == "$previous" ]]; then
    # Same version again (a re-run job): no migration, but make sure it is up and healthy, so
    # a re-run after a crash repairs the stack instead of reporting success.
    log "sha-$sha is the current version; making sure it runs"
    start_version "$sha"
    return
  fi

  git -C "$root" fetch --quiet origin main
  # Only recent commits of main: never a fork or a PR, never an old release. (Read into a
  # variable first: with pipefail, `rev-list | grep -q` can fail on SIGPIPE when grep stops early.)
  local recent
  recent="$(git -C "$root" rev-list --first-parent -n "$DEPLOY_WINDOW" origin/main)"
  if ! grep -qx "$sha" <<<"$recent"; then
    echo "deploy: $sha is not one of the last $DEPLOY_WINDOW commits of origin/main" >&2
    return 1
  fi

  log "checking out $sha (previous: ${previous:-none})"
  checkout "$sha"
  export IMAGE_TAG="sha-$sha"
  if ! compose pull --quiet; then
    log "pulling sha-$sha failed: the running version was not touched"
    back_to "$previous"
    return 1
  fi

  log "migrations (new image, old app still serving)"
  if ! compose run --rm migrate; then
    log "migration failed: the running version was not touched"
    back_to "$previous"
    return 1
  fi

  log "starting sha-$sha"
  if start_version "$sha"; then
    [[ -n "$previous" ]] && echo "$previous" >"$state/previous"
    echo "$sha" >"$state/current"
    log "sha-$sha is running"
    return 0
  fi

  log "sha-$sha did not become healthy"
  if [[ -z "$previous" ]]; then
    log "no previous version to go back to; the stack is down"
    return 1
  fi
  log "starting the previous version sha-$previous again"
  back_to "$previous"
  if ! start_version "$previous"; then
    log "ROLLBACK ALSO FAILED: sha-$previous did not become healthy either; see 'status'"
  fi
  return 1
}

rollback() {
  local current previous
  if [[ ! -s "$state/previous" || ! -s "$state/current" ]]; then
    echo "rollback: no previous version recorded" >&2
    return 1
  fi
  current="$(cat "$state/current")"
  previous="$(cat "$state/previous")"
  log "rolling back sha-$current -> sha-$previous (schema stays; no down migrations)"
  # The two swap: a second rollback goes forward again to the version just left.
  checkout "$previous"
  export IMAGE_TAG="sha-$previous"
  if ! compose pull --quiet || ! start_version "$previous"; then
    log "rollback failed: sha-$previous did not start; tree left on it, see 'status'"
    return 1
  fi
  echo "$current" >"$state/previous"
  echo "$previous" >"$state/current"
  log "sha-$previous is running (a second rollback returns to sha-$current)"
}

status() {
  echo "current:  $(cat "$state/current" 2>/dev/null || echo none)"
  echo "previous: $(cat "$state/previous" 2>/dev/null || echo none)"
  compose ps --format 'table {{.Service}}\t{{.Image}}\t{{.Status}}'
}

main "$@"
exit $?
