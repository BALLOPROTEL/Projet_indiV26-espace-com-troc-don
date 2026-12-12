#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"

APP_PUBLIC_URL="https://app.projet-indiv26.test"
AUTH_PUBLIC_URL="https://auth.projet-indiv26.test"

echo "=== M7 - Building Kubernetes images ==="

revision_args=()
if [[ "${M7_CI_SCAN:-false}" == true ]]; then
  [[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_SHA:-}" =~ ^[0-9a-f]{40}$ &&
     "${M7_REUSE_LOCAL_IMAGES:-false}" == false ]] || {
    echo "[FAIL] CI scans require a valid hosted CI SHA and fresh builds." >&2
    exit 1
  }
  [[ "${GITHUB_REPOSITORY:-}" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ ]]
  revision_args=(--label "org.opencontainers.image.revision=${GITHUB_SHA}"
    --label "org.opencontainers.image.source=https://github.com/${GITHUB_REPOSITORY}")
fi

# Explicit opt-in for Codespaces resumptions: keep existing tagged images,
# but build every missing one. Normal M7 runs continue to rebuild all images.
build_image() {
  local image="$1"
  shift

  if [ "${M7_REUSE_LOCAL_IMAGES:-false}" = "true" ] &&
    docker image inspect "${image}" >/dev/null 2>&1; then
    echo "[SKIP] Existing local image: ${image}"
    return 0
  fi

  local available_kib
  available_kib="$(df -Pk "${ROOT_DIR}" | awk 'NR == 2 { print $4 }')"
  if [ "${available_kib}" -lt 4194304 ]; then
    echo "[FAIL] Less than 4 GiB free before building ${image}."
    exit 1
  fi

  echo "[INFO] Building ${image}..."
  docker build -t "${image}" "${revision_args[@]}" "$@" .
}


build_image projet-indiv26-gateway:m7-local -f apps/gateway/Dockerfile

build_image projet-indiv26-catalog-service:m7-local -f apps/catalog-service/Dockerfile
build_image projet-indiv26-catalog-migrate:m7-local --target migration -f apps/catalog-service/Dockerfile

build_image projet-indiv26-marketplace-service:m7-local -f apps/marketplace-service/Dockerfile
build_image projet-indiv26-marketplace-migrate:m7-local --target migration -f apps/marketplace-service/Dockerfile

build_image projet-indiv26-notification-service:m8-local -f apps/notification-service/Dockerfile
build_image projet-indiv26-notification-migrate:m8-local --target migration -f apps/notification-service/Dockerfile

build_image projet-indiv26-commerce-service:l5a-local -f apps/commerce-service/Dockerfile
build_image projet-indiv26-commerce-migrate:l5a-local --target migration -f apps/commerce-service/Dockerfile

build_image projet-indiv26-web:m7-local \
  --build-arg NEXT_PUBLIC_API_URL=/api \
  --build-arg NEXT_PUBLIC_SITE_URL="${APP_PUBLIC_URL}" \
  --build-arg NEXT_PUBLIC_KEYCLOAK_URL="${AUTH_PUBLIC_URL}" \
  --build-arg NEXT_PUBLIC_KEYCLOAK_REALM=projet-indiv26 \
  --build-arg NEXT_PUBLIC_KEYCLOAK_CLIENT_ID=web \
  --build-arg API_INTERNAL_URL=http://gateway:3000 \
  -f apps/web/Dockerfile

build_image projet-indiv26-prometheus:sec03-local -f infra/prometheus/Dockerfile
build_image projet-indiv26-grafana:sec03-local -f infra/grafana/Dockerfile
build_image projet-indiv26-postgres:sec03-local -f infra/postgres/Dockerfile
build_image projet-indiv26-rabbitmq:sec03-local -f infra/rabbitmq/Dockerfile
build_image projet-indiv26-keycloak:m7-local -f infra/keycloak/Dockerfile.k8s
build_image projet-indiv26-minio:lot9b-local -f infra/minio/Dockerfile.server
build_image projet-indiv26-minio-bootstrap:lot9b-local -f infra/minio/Dockerfile.mc-bootstrap

echo "M7 Kubernetes images: PASS"
