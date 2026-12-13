#!/usr/bin/env bash
set -euo pipefail

export COMPOSE_PROJECT_NAME="projet-indiv26-m6-ci"

if [[ "${J08_RUN_PAGINATION_BASELINE:-false}" == true ]]; then
  [[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || {
    echo "[FAIL] J08 benchmark requires a disposable GitHub-hosted runner." >&2; exit 1;
  }
  if ! j08_containers="$(docker ps -aq --filter "label=com.docker.compose.project=${COMPOSE_PROJECT_NAME}")"; then
    echo "[FAIL] J08 could not inspect containers; refusing cleanup." >&2; exit 1
  fi
  if ! j08_volumes="$(docker volume ls -q --filter "label=com.docker.compose.project=${COMPOSE_PROJECT_NAME}")"; then
    echo "[FAIL] J08 could not inspect volumes; refusing cleanup." >&2; exit 1
  fi
  [[ -z "${j08_containers}" && -z "${j08_volumes}" ]] || {
    echo "[FAIL] J08 refuses an existing Compose project or volume." >&2; exit 1;
  }
fi
export POSTGRES_HOST_PORT=55433
export RABBITMQ_AMQP_HOST_PORT=55672
export RABBITMQ_MANAGEMENT_HOST_PORT=15682
export KEYCLOAK_HOST_PORT=18081
export MINIO_API_HOST_PORT=19000
export MINIO_CONSOLE_HOST_PORT=19001
export CATALOG_HOST_PORT=13101
export MARKETPLACE_HOST_PORT=13102
export NOTIFICATION_HOST_PORT=13103
export GATEWAY_HOST_PORT=13000
export WEB_HOST_PORT=13001
export KEYCLOAK_PUBLIC_URL=http://localhost:18081
export WEB_PUBLIC_URL=http://localhost:13001

smoke_dir=".m6-smoke"
export KEYCLOAK_REALM_FILE="./${smoke_dir}/keycloak-realm.json"
requester_realm=""
compose_args=(-f compose.yaml)

cleanup() {
  local exit_status=$?
  # Collect only container state, not logs, environment or credentials.
  # The workflow-level failure diagnostic runs after this isolated stack is gone.
  if [[ "$exit_status" != 0 && "${GITHUB_ACTIONS:-false}" == true ]]; then
    echo "[DIAG] Isolated Compose container state before cleanup"
    local container_id
    while IFS= read -r container_id; do
      [[ "$container_id" =~ ^[0-9a-f]{12,64}$ ]] || continue
      docker inspect --format '{{.Name}} state={{.State.Status}} exit={{.State.ExitCode}} oom={{.State.OOMKilled}} restarts={{.RestartCount}} {{if .State.Health}}health={{.State.Health.Status}}{{end}}' "$container_id" || true
    done < <(docker compose -f compose.yaml ps -aq 2>/dev/null || true)
    echo "[DIAG] Gateway health HTTP status (no response body)"
    curl --silent --output /dev/null --max-time 5 --write-out '%{http_code}\n' "http://127.0.0.1:${GATEWAY_HOST_PORT}/api/health/ready" || true
  fi
  docker compose -f compose.yaml down -v --remove-orphans >/dev/null 2>&1 || true
  if [[ -n "${requester_realm}" ]]; then
    rm -f -- "${requester_realm}"
    rmdir -- "$(dirname -- "${requester_realm}")"
  fi
  rm -rf "${smoke_dir}"
}

trap cleanup EXIT

rm -rf "${smoke_dir}"
mkdir -p "${smoke_dir}"

# Only the enriched browser suite requires the independent third member.
# Reuse the jury account factory, not the jury stack or its data.
unset JURY_REQUESTER_PASSWORD J007_PRIVACY_PASSWORD
if [[ "${M8_RUN_INTEGRATION:-false}" == "true" && "${M9_RUN_WORKFLOWS:-false}" == "true" && "${M9_RUN_BROWSER:-false}" == "true" && "${LOT9BF_RUN_BROWSER:-false}" == "true" ]]; then
  export JURY_REQUESTER_PASSWORD="$(openssl rand -hex 18)"
  export J007_PRIVACY_PASSWORD="$(openssl rand -hex 18)"
  if [[ "${GITHUB_ACTIONS:-false}" == "true" ]]; then
    printf '::add-mask::%s\n' "${JURY_REQUESTER_PASSWORD}"
    printf '::add-mask::%s\n' "${J007_PRIVACY_PASSWORD}"
  fi
fi

SMOKE_WEB_URL="${WEB_PUBLIC_URL}" node - <<'NODE'
const fs = require('node:fs');

const realm = JSON.parse(
  fs.readFileSync('infra/keycloak/projet-indiv26-realm.json', 'utf8'),
);
const webUrl = process.env.SMOKE_WEB_URL;
const webClient = realm.clients?.find((client) => client.clientId === 'web');

if (!webClient || !webUrl) {
  throw new Error('Missing Web client or SMOKE_WEB_URL');
}

webClient.rootUrl = webUrl;
webClient.baseUrl = webUrl;
webClient.redirectUris = [`${webUrl}/*`];
webClient.webOrigins = [webUrl];
webClient.attributes = {
  ...(webClient.attributes ?? {}),
  'pkce.code.challenge.method': 'S256',
  'post.logout.redirect.uris': `${webUrl}/*`,
};

fs.writeFileSync(
  '.m6-smoke/keycloak-realm.json',
  `${JSON.stringify(realm, null, 2)}\n`,
);
NODE

if [[ -n "${JURY_REQUESTER_PASSWORD:-}" ]]; then
  requester_realm="$(node --input-type=module - <<'NODE'
import { readFileSync, chmodSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { prepareJuryRealm, writeDisposableRealm } from './scripts/jury-realm-prepare.mjs';
const base = JSON.parse(readFileSync('.m6-smoke/keycloak-realm.json', 'utf8'));
const realm = prepareJuryRealm(base, process.env.JURY_REQUESTER_PASSWORD);
const password = process.env.J007_PRIVACY_PASSWORD;
if (!password || password.length < 14 || realm.users.some(u => u.username === 'demo-privacy-j007')) throw new Error('Invalid isolated privacy fixture');
realm.users.push({id:randomUUID(),username:'demo-privacy-j007',enabled:true,emailVerified:true,email:'demo-privacy-j007@example.invalid',firstName:'Privacy',lastName:'Fixture',realmRoles:['USER'],requiredActions:[],credentials:[{type:'password',value:password,temporary:false}]});
const output = writeDisposableRealm(realm);
chmodSync(output, 0o640);
process.stdout.write(output);
NODE
)"
  export KEYCLOAK_REALM_FILE="${requester_realm}"
  realm_gid="$(stat -c '%g' "${requester_realm}")"
  printf 'services:\n  keycloak:\n    group_add:\n      - "%s"\n' "${realm_gid}" > "${smoke_dir}/keycloak-requester.override.yaml"
  compose_args+=(-f "${smoke_dir}/keycloak-requester.override.yaml")
  echo "Disposable integration requester prepared with USER role."
fi

# J00.6-E: shorten the real TTL only in the explicitly selected disposable browser CI.
if [[ "${J006_RUN_EXPIRY:-false}" == "true" ]]; then
  if [[ "${M8_RUN_INTEGRATION:-false}" != "true" ||
        "${M9_RUN_WORKFLOWS:-false}" != "true" ||
        "${M9_RUN_BROWSER:-false}" != "true" ||
        "${M6_CI_CAPTURE_IMAGES:-false}" == "true" ]]; then
    echo "[FAIL] J006 expiry requires isolated integration/browser CI without image capture." >&2
    exit 1
  fi
  printf 'services:\n  catalog-service:\n    environment:\n      PRODUCT_RESERVATION_TTL_SECONDS: "60"\n' > "${smoke_dir}/j006-stock.override.yaml"
  compose_args+=(-f "${smoke_dir}/j006-stock.override.yaml")
fi

echo "=== M6 isolated Compose smoke ==="
docker compose "${compose_args[@]}" up -d --build

bash scripts/m6-compose-check.sh

# New isolated installations must not require the old monolith or its schema.
services="$(docker compose -f compose.yaml config --services)"
if grep -Eq '^legacy-(api|migrate)$' <<< "${services}"; then
  echo "[FAIL] Legacy remains in Compose model" >&2
  exit 1
fi
legacy_table="$(docker compose -f compose.yaml exec -T postgres psql -U app -d projet_indiv26 -Atqc "SELECT to_regclass('public.\"Listing\"') IS NULL;")"
test "${legacy_table}" = "t"
curl -fsS "http://127.0.0.1:${GATEWAY_HOST_PORT}/api/health/ready" >/dev/null
for route in auth auth/protected auth/user auth/moderator auth/admin; do
  status="$(curl -sS -o /dev/null -w '%{http_code}' "http://127.0.0.1:${GATEWAY_HOST_PORT}/api/${route}")"
  test "${status}" = "404"
done
echo "SIMP-02 fresh Compose without Legacy schema/services; Gateway ready and retired routes 404: PASS"

echo "[INFO] Validating the Web OIDC redirect registered by the smoke realm..."
verifier="m6-compose-smoke-pkce-verifier-2026"
challenge="$(
  printf '%s' "${verifier}" |
    openssl dgst -binary -sha256 |
    openssl base64 -A |
    tr '+/' '-_' |
    tr -d '='
)"

oidc_headers="${smoke_dir}/oidc-headers.txt"
oidc_status="$(
  curl -sS -o /dev/null -D "${oidc_headers}" -w '%{http_code}' -G     "${KEYCLOAK_PUBLIC_URL}/realms/projet-indiv26/protocol/openid-connect/auth"     --data-urlencode 'client_id=web'     --data-urlencode "redirect_uri=${WEB_PUBLIC_URL}/"     --data-urlencode 'response_type=code'     --data-urlencode 'scope=openid'     --data-urlencode 'prompt=none'     --data-urlencode "code_challenge=${challenge}"     --data-urlencode 'code_challenge_method=S256'
)"

if [[ "${oidc_status}" != "302" ]]; then
  echo "[FAIL] Web OIDC authorization returned HTTP ${oidc_status}; expected 302."
  cat "${oidc_headers}"
  exit 1
fi

location="$(awk 'BEGIN{IGNORECASE=1} /^location:/ {sub(/^[^:]*:[[:space:]]*/, ""); sub(/\r$/, ""); print; exit}' "${oidc_headers}")"
if [[ "${location}" != "${WEB_PUBLIC_URL}/"* ]]; then
  echo "[FAIL] Keycloak did not accept the M6 Web redirect URI."
  echo "Location: ${location}"
  exit 1
fi
echo "Web OIDC redirect URI: PASS"

echo "[INFO] Validating a real Keycloak token through the Gateway..."
token_response="$(
  curl -fsS -X POST     "${KEYCLOAK_PUBLIC_URL}/realms/projet-indiv26/protocol/openid-connect/token"     -H 'content-type: application/x-www-form-urlencoded'     --data-urlencode 'grant_type=password'     --data-urlencode 'client_id=cli'     --data-urlencode 'username=demo-user'     --data-urlencode 'password=demo-user-local'
)"

access_token="$(
  TOKEN_RESPONSE="${token_response}" node -e "
    const payload = JSON.parse(process.env.TOKEN_RESPONSE);
    if (!payload.access_token) process.exit(1);
    process.stdout.write(payload.access_token);
  "
)"

ACCESS_TOKEN="${access_token}" EXPECTED_ISSUER="${KEYCLOAK_PUBLIC_URL}/realms/projet-indiv26" node - <<'NODE'
const token = process.env.ACCESS_TOKEN;
const expectedIssuer = process.env.EXPECTED_ISSUER;
const payload = JSON.parse(
  Buffer.from(token.split('.')[1], 'base64url').toString('utf8'),
);
const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];

if (payload.iss !== expectedIssuer) {
  throw new Error(`Unexpected JWT issuer: ${payload.iss}`);
}
if (!audiences.includes('api')) {
  throw new Error(`JWT audience does not include api: ${JSON.stringify(payload.aud)}`);
}
console.log('Keycloak JWT issuer/audience: PASS');
NODE

auth_status="$(
  curl -sS -o "${smoke_dir}/authenticated-proposals.json" -w '%{http_code}'     -H "Authorization: Bearer ${access_token}"     "http://127.0.0.1:${GATEWAY_HOST_PORT}/api/proposals/me"
)"

if [[ "${auth_status}" != "200" ]]; then
  echo "[FAIL] Authenticated Gateway request returned HTTP ${auth_status}; expected 200."
  cat "${smoke_dir}/authenticated-proposals.json"
  exit 1
fi
echo "Keycloak JWT -> Gateway -> Marketplace: PASS"

echo "M6 isolated Compose smoke: PASS"

# Opt-in only on a fresh hosted CI stack; no production data or live cluster.
if [[ "${J08_RUN_PAGINATION_BASELINE:-false}" == true ]]; then
  node scripts/j08-pagination-baseline.mjs
fi

# M8-B opt-in: reuse the same disposable and health-checked Compose stack,
# including real Keycloak, PostgreSQL migrations and RabbitMQ connections.
if [[ "${M8_RUN_INTEGRATION:-false}" == "true" ]]; then
  echo "=== M8-B real multi-service integration ==="
  node scripts/m8-compose-integration.mjs

  if [[ "${M8_RUN_E2E:-false}" == "true" ]]; then
    echo "=== M8-C real TROC / security / resilience E2E ==="
    node scripts/m8-compose-e2e.mjs
  fi

  # LOT9BF is independently opt-in: it only requires the outer M8 stack.
  if [[ "${LOT9BF_RUN_MEDIA:-false}" == "true" ]]; then
    echo "=== LOT 9B-F: real five-photo MinIO publication and moderation ==="
    node scripts/lot9bf-media-certification.mjs
  fi

  if [[ "${M9_RUN_WORKFLOWS:-false}" == "true" ]]; then
    echo "=== M9 real DON/TROC owner inbox and rejection workflow ==="
    node scripts/m9-compose-workflows.mjs

    if [[ "${M9_RUN_BROWSER:-false}" == "true" ]]; then
      echo "=== M9 real Chrome visual acceptance — anonymous views ==="
      node scripts/m9-browser-visual.mjs
    fi
  fi
fi

# Capture only in the hosted Build job, before the existing isolated cleanup.
if [[ "${M6_CI_CAPTURE_IMAGES:-false}" == true ]]; then
  bash scripts/ci-capture-compose-images.sh
fi
