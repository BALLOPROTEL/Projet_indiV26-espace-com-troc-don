#!/usr/bin/env bash
# Exercise the common preloader without Docker, network access or real images.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
export CALLS="$tmp/calls"
export PATH="$tmp:$PATH"
cat > "$tmp/docker" <<'STUB'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$CALLS"
case "$1" in
  image) [[ "$MODE" == cached ]] || grep -Fxq -- "$3" "$CALLS.tags" ;;
  pull) [[ "$MODE" == fallback && "$2" == docker.io/library/* ]] ;;
  tag) printf '%s\n' "$3" >> "$CALLS.tags" ;;
  *) exit 99 ;;
esac
STUB
printf '#!/usr/bin/env bash\nexit 0\n' > "$tmp/sleep"
chmod +x "$tmp/docker" "$tmp/sleep"
touch "$CALLS.tags"
export MODE=cached
bash "$root/scripts/ci-preload-images.sh"
[[ "$(grep -c '^image inspect ' "$CALLS")" == 8 ]]
if grep -q '^pull ' "$CALLS"; then exit 1; fi
: > "$CALLS"
export MODE=fallback
bash "$root/scripts/ci-preload-images.sh"
grep -q '^pull public.ecr.aws/docker/library/postgres:16-alpine$' "$CALLS"
grep -q '^pull mirror.gcr.io/library/postgres:16-alpine$' "$CALLS"
grep -q '^tag docker.io/library/postgres:16-alpine postgres:16-alpine$' "$CALLS"
[[ "$(wc -l < "$CALLS.tags")" == 4 ]]
: > "$CALLS.tags"
: > "$CALLS"
export MODE=failed
if bash "$root/scripts/ci-preload-images.sh"; then
  echo "[FAIL] Preloader accepted unavailable images." >&2
  exit 1
fi
[[ "$(grep -c '^pull ' "$CALLS")" == 6 ]]
if grep -q '^tag ' "$CALLS"; then exit 1; fi
echo "[OK] CI image preloader: cache, fallback and fail-closed paths."
