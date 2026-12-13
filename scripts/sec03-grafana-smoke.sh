#!/usr/bin/env bash
# Smoke-test the actual scanned image with the committed LOT 7 provisioning.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
image="${1:?Usage: sec03-grafana-smoke.sh IMAGE}"
config="$ROOT_DIR/infra/k8s/minikube/grafana-configmap.yaml"
tmp="$(mktemp -d)"
cid=""
cleanup() {
  local status=$?
  if [[ -n "$cid" ]]; then
    if [[ "$status" -ne 0 ]]; then
      docker logs --tail 80 "$cid" >&2 || true
    fi
    docker rm -f "$cid" >/dev/null 2>&1 || true
  fi
  rm -rf "$tmp"
}
trap cleanup EXIT

# Extract the literal YAML block values from this known ConfigMap layout.
extract_block() {
  local key="$1" destination="$2"
  awk -v key="$key" '
    $0 == "  " key ": |" { found=1; next }
    found && /^    / { print substr($0,5); next }
    found && /^$/ { print ""; next }
    found { exit }
    END { if (!found) exit 1 }
  ' "$config" > "$destination"
  test -s "$destination"
  chmod 0644 "$destination"
}
extract_block datasource.yaml "$tmp/datasource.yaml"
extract_block dashboard-provider.yaml "$tmp/provider.yaml"
extract_block lot7-dashboard.json "$tmp/dashboard.json"
jq -e '.uid == "lot7-gateway-observability"' "$tmp/dashboard.json" >/dev/null

# A short-lived certificate is trusted only by this isolated smoke test.
# The private key stays in the mktemp directory (0700) and is mounted read-only.
openssl req -x509 -newkey rsa:3072 -noenc -sha256 -days 1 \
  -subj '/CN=127.0.0.1' -addext 'subjectAltName=IP:127.0.0.1' \
  -keyout "$tmp/smoke-tls.key" -out "$tmp/smoke-tls.crt" >/dev/null 2>&1
chmod 0444 "$tmp/smoke-tls.crt" "$tmp/smoke-tls.key"

cid="$(docker run -d --user 472:472 \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  --tmpfs /tmp:rw,nosuid,nodev \
  --tmpfs /var/lib/grafana:rw,nosuid,nodev,uid=472,gid=472,mode=0750 \
  -p 127.0.0.1::3000 \
  -e GF_AUTH_ANONYMOUS_ENABLED=true \
  -e GF_AUTH_ANONYMOUS_ORG_ROLE=Viewer \
  -e GF_AUTH_BASIC_ENABLED=false \
  -e GF_SECURITY_DISABLE_INITIAL_ADMIN_CREATION=true \
  -e GF_LOG_MODE=console \
  -e GF_SERVER_PROTOCOL=https \
  -e GF_SERVER_CERT_FILE=/etc/grafana/smoke-tls.crt \
  -e GF_SERVER_CERT_KEY=/etc/grafana/smoke-tls.key \
  -v "$tmp/smoke-tls.crt:/etc/grafana/smoke-tls.crt:ro" \
  -v "$tmp/smoke-tls.key:/etc/grafana/smoke-tls.key:ro" \
  -e GF_ANALYTICS_REPORTING_ENABLED=false \
  -e GF_ANALYTICS_CHECK_FOR_UPDATES=false \
  -e GF_ANALYTICS_CHECK_FOR_PLUGIN_UPDATES=false \
  -e GF_PLUGINS_PREINSTALL_DISABLED=true \
  -v "$tmp/datasource.yaml:/etc/grafana/provisioning/datasources/datasource.yaml:ro" \
  -v "$tmp/provider.yaml:/etc/grafana/provisioning/dashboards/provider.yaml:ro" \
  -v "$tmp/dashboard.json:/etc/grafana/dashboards/lot7-dashboard.json:ro" \
  "$image")"
endpoint="$(docker port "$cid" 3000/tcp)"
[[ "$endpoint" =~ ^127\.0\.0\.1:[0-9]+$ ]]
url="https://$endpoint"
for attempt in $(seq 1 60); do
  if curl --proto "=https" --cacert "$tmp/smoke-tls.crt" --silent --fail --max-time 3 "$url/api/health" | jq -e '.database == "ok"' >/dev/null &&
     curl --proto "=https" --cacert "$tmp/smoke-tls.crt" --silent --fail --max-time 3 "$url/api/datasources/uid/prometheus" | jq -e '.uid == "prometheus" and .type == "prometheus"' >/dev/null &&
     curl --proto "=https" --cacert "$tmp/smoke-tls.crt" --silent --fail --max-time 3 "$url/api/search?query=LOT%207" | jq -e 'any(.[]; .uid == "lot7-gateway-observability")' >/dev/null; then
    echo "[OK] Grafana health, Prometheus datasource and LOT 7 dashboard."
    exit 0
  fi
  if [[ "$(docker inspect --format '{{.State.Running}}' "$cid")" != true ]]; then
    echo "[FAIL] Grafana stopped before provisioning completed." >&2
    exit 1
  fi
  sleep 2
done
echo "[FAIL] Grafana health or provisioning did not become ready." >&2
exit 1
