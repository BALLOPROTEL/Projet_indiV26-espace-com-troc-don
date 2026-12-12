#!/bin/sh
# Choose a PostgreSQL 16 data directory without moving existing database files.
set -eu

case "${1:-}" in
  postgres|-*) ;;
  *) exec /usr/local/bin/docker-entrypoint.sh "$@" ;;
esac

root="${PGDATA:?PGDATA is required}"
[ -d "$root" ] && [ ! -L "$root" ] || {
  echo "[FAIL] PGDATA mount must be an existing real directory." >&2
  exit 1
}
child="$root/pgdata"
die() { echo "[FAIL] PostgreSQL storage layout is ambiguous or not writable; refusing initialization." >&2; exit 1; }

# A legacy database at the volume root always retains its exact path.
# Never silently select a second database, or follow a storage symlink.
if [ -s "$root/PG_VERSION" ]; then
  [ ! -L "$root/PG_VERSION" ] && [ ! -e "$child" ] && [ ! -L "$child" ] || die
elif [ -e "$child" ] || [ -L "$child" ]; then
  [ -d "$child" ] && [ ! -L "$child" ] || die
  # The root must contain only the dedicated directory and optional lost+found.
  for entry in "$root"/* "$root"/.[!.]* "$root"/..?*; do
    [ -e "$entry" ] || [ -L "$entry" ] || continue
    case "$entry" in
      "$child"|"$root/lost+found") ;;
      *) die ;;
    esac
  done
  [ ! -L "$child/PG_VERSION" ] || die
  PGDATA="$child"
else
  # Refuse unknown/partial layouts rather than creating a parallel empty DB.
  for entry in "$root"/* "$root"/.[!.]* "$root"/..?*; do
    [ -e "$entry" ] || [ -L "$entry" ] || continue
    case "$entry" in "$root/lost+found") ;; *) die ;; esac
  done
  if [ "$(stat -c '%u' "$root")" != "$(id -u)" ] || [ -e "$root/lost+found" ]; then
    # Fresh Kubernetes volume: fsGroup/provisioner grants directory creation.
    # mkdir is intentionally not recursive and never changes the parent owner.
    (umask 077; mkdir "$child") || die
    PGDATA="$child"
  fi
fi
[ "$(stat -c '%u' "$PGDATA")" = "$(id -u)" ] && [ -w "$PGDATA" ] || die
export PGDATA
exec /usr/local/bin/docker-entrypoint.sh "$@"
