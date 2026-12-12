#!/usr/bin/env bash
set -euo pipefail
# No configurable target, external host, user credentials or active scan.
[[ "${GITHUB_ACTIONS:-}" == true ]]
[[ "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
project="sec06-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
# Fixed loopback ports for the disposable API assertions.
export WEB_HOST_PORT=3001 KEYCLOAK_HOST_PORT=8081
export WEB_PUBLIC_URL=http://localhost:3001 KEYCLOAK_PUBLIC_URL=http://localhost:8081
export KEYCLOAK_REALM_FILE=./infra/keycloak/projet-indiv26-realm.json
network="${project}-scanner"
work="$(mktemp -d)"
mkdir -p reports/dast
compose=(docker compose --env-file /dev/null -p "$project" -f compose.yaml)
cleanup() {
  local status=$?
  trap - EXIT
  "${compose[@]}" down -v --remove-orphans >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  rm -rf "$work"
  exit "$status"
}
trap cleanup EXIT
# Pull official scanner before isolating it; record the exact resolved digest.
docker pull ghcr.io/zaproxy/zaproxy:stable
image="$(docker image inspect --format '{{index .RepoDigests 0}}' ghcr.io/zaproxy/zaproxy:stable)"
[[ "$image" =~ ^ghcr\.io/zaproxy/zaproxy@sha256:[a-f0-9]{64}$ ]]
printf '%s\n' "$image" > reports/dast/scanner-image.txt
"${compose[@]}" up -d --build --wait --wait-timeout 300 web
web_id="$("${compose[@]}" ps -q web)"
[[ -n "$web_id" ]]
[[ "$(docker inspect --format '{{index .Config.Labels "com.docker.compose.project"}}' "$web_id")" == "$project" ]]
docker network create --internal "$network" >/dev/null
docker network connect --alias sec06-web "$network" "$web_id"
[[ "$(docker network inspect --format '{{.Internal}}' "$network")" == true ]]
# Scanner user needs write permission only in this ephemeral report mount.
chmod 0777 "$work"
# Check the real application and authorization boundary before scanning.
api_status=0
bash scripts/sec06-api-check.sh > reports/dast/api-checks.tsv || api_status=$?
cat reports/dast/api-checks.tsv
if [[ "$api_status" != 0 ]]; then exit "$api_status"; fi
set +e
docker run --rm --network "$network" --cap-drop ALL --security-opt no-new-privileges \
  -v "$work:/zap/wrk:rw" "$image" zap-baseline.py \
  -t http://sec06-web:3001 -m 2 -T 10 -J raw.json > "$work/scanner.log" 2>&1
status=$?
set -e
printf 'ZAP exit code: %s\n' "$status"
# Raw requests, URLs, payloads, and scanner logs are never uploaded.
gate=0
python3 scripts/sec06-report.py "$status" web < "$work/raw.json" > reports/dast/baseline.json || gate=$?
cat reports/dast/baseline.json
if [[ "$gate" != 0 ]]; then exit "$gate"; fi
# Separate passive scan seeded at a public API route; no auth token or active scan.
rm -f "$work/raw.json"
status=0
docker run --rm --network "$network" --cap-drop ALL --security-opt no-new-privileges \
  -v "$work:/zap/wrk:rw" "$image" zap-baseline.py \
  -t http://sec06-web:3001/api/listings -m 1 -T 10 -J raw.json > "$work/scanner-api.log" 2>&1 || status=$?
gate=0
python3 scripts/sec06-report.py "$status" api < "$work/raw.json" > reports/dast/api-baseline.json || gate=$?
cat reports/dast/api-baseline.json
if [[ "$gate" != 0 ]]; then exit "$gate"; fi

# A separate, deterministic authenticated passive scan. No spider or active
# scan and no token written to disk. The requestor must observe 200/200/403.
(
  source scripts/sec06-api-check.sh
  user_token="$(token_for demo-user)"
  [[ -n "$user_token" ]]
  printf '::add-mask::%s\n' "$user_token"
  export ZAP_AUTH_HEADER_VALUE="Bearer $user_token"
  export ZAP_AUTH_HEADER=Authorization
  export ZAP_AUTH_HEADER_SITE=sec06-web
  cp scripts/sec06-authenticated.yaml "$work/authenticated.yaml"
  plan_status=0
  docker run --rm --network "$network" --cap-drop ALL --security-opt no-new-privileges \
      --env ZAP_AUTH_HEADER_VALUE --env ZAP_AUTH_HEADER --env ZAP_AUTH_HEADER_SITE \
      -v "$work:/zap/wrk:rw" "$image" zap.sh -cmd -autorun /zap/wrk/authenticated.yaml \
      > "$work/scanner-auth.log" 2>&1 || plan_status=$?
  # Report only fixed categories/counts. Raw lines can contain Authorization.
  printf 'Authenticated ZAP process exit: %s\n' "$plan_status"
  for pattern in 'requestor' 'response code' 'warning' 'error' 'report' 'passiveScan-wait'; do
    count="$(grep -icF -- "$pattern" "$work/scanner-auth.log" || true)"
    printf 'ZAP diagnostic %s: %s\n' "$pattern" "$count"
  done
  if [[ "$plan_status" != 0 ]]; then
    echo "[FAIL] Authenticated ZAP plan did not complete successfully."
    exit "$plan_status"
  fi
  printf '%s\n' 'Authenticated requestor expected status checks completed.'
  auth_gate=0
  python3 scripts/sec06-report.py 0 user < "$work/auth-raw.json" > reports/dast/user-baseline.json || auth_gate=$?
  cat reports/dast/user-baseline.json
  exit "$auth_gate"
)
