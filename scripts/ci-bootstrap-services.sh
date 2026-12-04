#!/usr/bin/env bash
# Ephemeral GitHub Actions ONLY. Docker service containers are started as job
# steps rather than native job.services (which pull images before any retry or
# fallback can execute). Nothing here touches a Codespace or persistent volume.
set -euo pipefail

# Use the same bounded official-image preparation as Integration & E2E.
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || {
  echo "[FAIL] Disposable Bootstrap services require a GitHub-hosted CI runner." >&2
  exit 1
}
bash "$(dirname "${BASH_SOURCE[0]}")/ci-preload-images.sh"

cleanup_on_error() {
  docker rm -f bootstrap-ci-postgres bootstrap-ci-rabbitmq >/dev/null 2>&1 || true
}
trap cleanup_on_error ERR

# Build the same hardened PostgreSQL 16 image used in Compose and Kubernetes.
docker build -f infra/postgres/Dockerfile -t projet-indiv26-postgres:sec03-local .

# Reproduce the old action service ports/health checks; bind only to loopback.
docker run --detach --rm --name bootstrap-ci-postgres \
  --env POSTGRES_DB=projet_indiv26 --env POSTGRES_USER=app \
  --env POSTGRES_PASSWORD=app_ci_password \
  --publish 127.0.0.1:5432:5432 \
  --health-cmd 'pg_isready -U app -d projet_indiv26' \
  --health-interval 5s --health-timeout 3s --health-retries 10 \
  projet-indiv26-postgres:sec03-local

docker build -f infra/rabbitmq/Dockerfile -t projet-indiv26-rabbitmq:sec03-local .
docker run --detach --rm --name bootstrap-ci-rabbitmq \
  --publish 127.0.0.1:5672:5672 \
  --publish 127.0.0.1:15672:15672 \
  --health-cmd 'rabbitmq-diagnostics -q ping' \
  --health-interval 5s --health-timeout 5s --health-retries 20 \
  projet-indiv26-rabbitmq:sec03-local

for name in bootstrap-ci-postgres bootstrap-ci-rabbitmq; do
  ready=false
  for attempt in $(seq 1 90); do
    status="$(docker inspect --format '{{.State.Health.Status}}' "${name}")"
    if [[ "${status}" == healthy ]]; then ready=true; break; fi
    if [[ "${status}" == unhealthy ]]; then
      echo "[FAIL] CI service became unhealthy: ${name}" >&2
      exit 1
    fi
    sleep 2
  done
  if [[ "${ready}" != true ]]; then
    echo "[FAIL] CI service health timed out: ${name}" >&2
    exit 1
  fi
  echo "[CI] ${name} healthy."
done
trap - ERR
