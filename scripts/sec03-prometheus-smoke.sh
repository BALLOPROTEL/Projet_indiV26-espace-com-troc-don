#!/usr/bin/env bash
# Validate the actual scanned image with a TLS-only self-scrape and real query.
set -euo pipefail

image="${1:?Usage: sec03-prometheus-smoke.sh IMAGE}"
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

openssl req -x509 -newkey rsa:3072 -noenc -sha256 -days 1 \
  -subj '/CN=127.0.0.1' -addext 'subjectAltName=IP:127.0.0.1' \
  -keyout "$tmp/server.key" -out "$tmp/server.crt" >/dev/null 2>&1
cat > "$tmp/web.yml" <<'EOF'
tls_server_config:
  cert_file: /etc/prometheus/smoke.crt
  key_file: /etc/prometheus/smoke.key
EOF
cat > "$tmp/prometheus.yml" <<'EOF'
global:
  scrape_interval: 1s
scrape_configs:
  - job_name: self
    scheme: https
    tls_config:
      ca_file: /etc/prometheus/smoke.crt
    static_configs:
      - targets: ["127.0.0.1:9090"]
EOF
# Validate the actual committed Kubernetes configuration too, using a dummy
# credential confined to this temporary directory; no live secret is read.
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
awk 'found && /^    / {print substr($0,5); next}
     $0 == "  prometheus.yml: |" {found=1; next}
     found && /^$/ {print ""; next}
     found {exit}
     END {if (!found) exit 1}' "$root/infra/k8s/minikube/prometheus-configmap.yaml" > "$tmp/project.yml"
test -s "$tmp/project.yml"
printf '%s\n' 'sec03-synthetic-token' > "$tmp/metrics-token"
chmod 0444 "$tmp/"*
docker run --rm --entrypoint /bin/promtool --user 65534:65534 \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  -v "$tmp/project.yml:/etc/prometheus/project.yml:ro" \
  -v "$tmp/metrics-token:/etc/prometheus/secrets/metrics-token:ro" \
  "$image" check config /etc/prometheus/project.yml
docker run --rm --entrypoint /bin/promtool --user 65534:65534 \
  --read-only --cap-drop ALL --security-opt no-new-privileges \
  -v "$tmp/prometheus.yml:/etc/prometheus/prometheus.yml:ro" \
  -v "$tmp/server.crt:/etc/prometheus/smoke.crt:ro" \
  "$image" check config /etc/prometheus/prometheus.yml
cid="$(docker run -d --user 65534:65534 --read-only --cap-drop ALL \
  --security-opt no-new-privileges \
  --tmpfs /prometheus:rw,nosuid,nodev,uid=65534,gid=65534,mode=0750 \
  --tmpfs /tmp:rw,nosuid,nodev \
  -p 127.0.0.1::9090 \
  -v "$tmp/server.crt:/etc/prometheus/smoke.crt:ro" \
  -v "$tmp/server.key:/etc/prometheus/smoke.key:ro" \
  -v "$tmp/prometheus.yml:/etc/prometheus/prometheus.yml:ro" \
  -v "$tmp/web.yml:/etc/prometheus/web.yml:ro" \
  "$image" --config.file=/etc/prometheus/prometheus.yml \
  --storage.tsdb.path=/prometheus --web.config.file=/etc/prometheus/web.yml)"
endpoint="$(docker port "$cid" 9090/tcp)"
[[ "$endpoint" =~ ^127\.0\.0\.1:[0-9]+$ ]]
url="https://$endpoint"
request() {
  curl --proto '=https' --cacert "$tmp/server.crt" --silent --fail --max-time 5 "$@"
}
for attempt in $(seq 1 60); do
  if request "$url/-/ready" >/dev/null &&
     request "$url/api/v1/status/buildinfo" | jq -e '.status == "success"' >/dev/null &&
     request "$url/api/v1/query?query=up" | jq -e '.status == "success" and any(.data.result[]; .metric.job == "self" and .value[1] == "1")' >/dev/null &&
     request "$url/query" | grep -qi '<html'; then
    echo "[OK] Promtool, Prometheus TLS, self-scrape, query and web UI."
    exit 0
  fi
  if [[ "$(docker inspect --format '{{.State.Running}}' "$cid")" != true ]]; then
    echo "[FAIL] Prometheus stopped before becoming ready." >&2
    exit 1
  fi
  sleep 2
done
echo "[FAIL] Prometheus readiness, query or web UI did not pass." >&2
exit 1
