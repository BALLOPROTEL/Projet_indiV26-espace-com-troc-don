#!/usr/bin/env bash
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
# Fixed local URLs and only the disposable realm fixtures. Never print tokens.
web=http://127.0.0.1:3001
auth=http://localhost:8081/realms/projet-indiv26/protocol/openid-connect/token
realm=infra/keycloak/projet-indiv26-realm.json
http=(curl --noproxy '*' --silent --show-error --connect-timeout 3 --max-time 10)
token_for() {
  local account="$1" password response
  case "$account" in demo-user|demo-admin) ;; *) return 1 ;; esac
  password="$(jq -er --arg account "$account" '.users[] | select(.username == $account) | .credentials[] | select(.type == "password") | .value' "$realm")"
  [[ -n "$password" ]]
  for attempt in $(seq 1 30); do
    if response="$("${http[@]}" --resolve localhost:8081:127.0.0.1 --fail --request POST "$auth" \
      --data-urlencode 'grant_type=password' --data-urlencode 'client_id=cli' \
      --data-urlencode "username=$account" --data-urlencode "password=$password" 2>/dev/null)"; then
      local token
      token="$(jq -er '.access_token | select(type == "string" and length > 0)' <<< "$response")"
      # Only validate claim shape here; the API still verifies signature and authorization.
      if ! printf '%s' "$token" | node -e '
        const fs = require("node:fs");
        const parts = fs.readFileSync(0, "utf8").split(".");
        if (parts.length !== 3) process.exit(1);
        const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
        const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
        if (claims.iss !== "http://localhost:8081/realms/projet-indiv26" ||
            !aud.includes("api") || !claims.sub) process.exit(1);
      '; then
        echo "Fixture token issuer, audience or subject mismatch" >&2
        return 1
      fi
      printf '%s\n' "$token"
      return
    fi
    sleep 2
  done
  echo "Synthetic account token unavailable" >&2
  return 1
}
assert_status() {
  local actor="$1" path="$2" expected="$3" token="${4:-}" actual
  local headers=()
  if [[ -n "$token" ]]; then headers=(-H "Authorization: Bearer $token"); fi
  actual="$("${http[@]}" "${headers[@]}" --output /dev/null --write-out '%{http_code}' "$web$path")"
  printf '%s\t%s\t%s\t%s\n' "$actor" "$path" "$expected" "$actual"
  [[ "$actual" == "$expected" ]]
}
# Sourcing this file only exposes functions; execution runs the RBAC suite.
if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then
  # Check the effective HTML policy, not just the configuration file.
  # Only emit a constant PASS marker, never the response or cookies.
  csp="$("${http[@]}" --dump-header - --output /dev/null "$web/" |
    tr -d '\r' | awk 'tolower($1) == "content-security-policy:" { $1=""; sub(/^ /, ""); print }')"
  [[ "$csp" == *"default-src 'self'"* ]]
  [[ "$csp" == *"object-src 'none'"* ]]
  [[ "$csp" == *"frame-src 'self' http://localhost:8081"* ]]
  [[ "$csp" != *"unsafe-eval"* ]]
  [[ "$csp" != *" *"* ]]
  echo '[OK] Restrictive production CSP header present.' >&2
  printf 'actor\tpath\texpected\tactual\n'
  assert_status anonymous /api/listings 200
  assert_status anonymous /api/products 200
  assert_status anonymous /api/cart 401
  assert_status anonymous /api/listings/me 401
  assert_status anonymous /api/admin/catalog/summary 401
  user_token="$(token_for demo-user)"
  admin_token="$(token_for demo-admin)"
  assert_status USER /api/cart 200 "$user_token"
  assert_status USER /api/listings/me 200 "$user_token"
  assert_status USER /api/admin/catalog/summary 403 "$user_token"
  assert_status ADMIN /api/admin/catalog/summary 200 "$admin_token"
fi
