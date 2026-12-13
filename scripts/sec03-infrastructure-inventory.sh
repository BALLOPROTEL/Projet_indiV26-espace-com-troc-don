#!/usr/bin/env bash
# Resolve the currently declared infrastructure images without starting services.
# The application and migration images are already scanned in Bootstrap.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source scripts/m7-image-inventory.sh
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
export KEYCLOAK_PUBLIC_URL=https://auth.example.invalid
export KEYCLOAK_REALM_FILE=./infra/keycloak/projet-indiv26-realm.json
export JURY_REALM_GID=1000

expected_services="$(printf '%s\n' "${M6_APPLICATION_SERVICES[@]}" postgres rabbitmq keycloak minio minio-init | sort -u)"
for variant in local codespaces jury; do
  args=(-f compose.yaml)
  case "$variant" in
    codespaces) args+=(-f .devcontainer/compose.codespaces.yml);;
    jury) args+=(-f demo/jury/compose.jury.yml);;
  esac
  docker compose --env-file /dev/null "${args[@]}" config --format json > "$work/$variant.json"
  [[ "$(jq -r '.services | keys[]' "$work/$variant.json" | sort -u)" == "$expected_services" ]]
  # Compare only the image/build definition, not environment values or secrets.
  jq -Sc '[.services | to_entries[] |
    select(.key == "postgres" or .key == "rabbitmq" or .key == "keycloak" or .key == "minio" or .key == "minio-init") |
    {name: .key, image: .value.image, build: .value.build}] | sort_by(.name)' \
    "$work/$variant.json" > "$work/$variant.images"
  cmp -s "$work/local.images" "$work/$variant.images"
done
compose="$work/local.json"
keycloak="$(sed -n 's/^ARG KEYCLOAK_IMAGE=//p' infra/keycloak/Dockerfile.k8s)"
[[ "$keycloak" =~ ^quay\.io/keycloak/keycloak@sha256:[0-9a-f]{64}$ ]]
runtime="$(sed -n 's/^ARG KEYCLOAK_RUNTIME_IMAGE=//p' infra/keycloak/Dockerfile.k8s)"
[[ "$runtime" =~ ^docker\.io/library/eclipse-temurin@sha256:[0-9a-f]{64}$ ]]
jq -e '
  .services.keycloak.image == "projet-indiv26-keycloak:sec03-dev" and
  .services.keycloak.build.dockerfile == "infra/keycloak/Dockerfile.k8s" and
  .services.keycloak.build.target == "keycloak-dev" and
  .services.postgres.image == "projet-indiv26-postgres:sec03-local" and
  .services.postgres.build.dockerfile == "infra/postgres/Dockerfile" and
  .services.rabbitmq.image == "projet-indiv26-rabbitmq:sec03-local" and
  .services.rabbitmq.build.dockerfile == "infra/rabbitmq/Dockerfile" and
  .services.minio.image == "projet-indiv26-minio:lot9b-local" and
  .services.minio.build.dockerfile == "infra/minio/Dockerfile.server" and
  .services["minio-init"].image == "projet-indiv26-minio-bootstrap:lot9b-local" and
  .services["minio-init"].build.dockerfile == "infra/minio/Dockerfile.mc-bootstrap"
' "$compose" >/dev/null

# Kustomize emits simple image scalars for the tracked workloads. Fail closed
# when a new workload appears or the declared local image inventory drifts.
kubectl kustomize infra/k8s/minikube > "$work/k8s.yaml"
awk '/^[[:space:]]+image: / {print $2}' "$work/k8s.yaml" | sort -u > "$work/k8s-images"
prometheus="$(awk '/^[[:space:]]+image: / {print $2}' infra/k8s/minikube/prometheus-deployment.yaml)"
grafana="$(awk '/^[[:space:]]+image: / {print $2}' infra/k8s/minikube/grafana-deployment.yaml)"
[[ "$prometheus" == "projet-indiv26-prometheus:sec03-local" ]]
[[ "$grafana" == "projet-indiv26-grafana:sec03-local" ]]
printf '%s\n' "${M7_APPLICATION_IMAGES[@]}" "${M7_INFRASTRUCTURE_IMAGES[@]}" | sort -u > "$work/expected"
diff -u "$work/expected" "$work/k8s-images" >&2
grep -Fxq "ARG KEYCLOAK_IMAGE=$keycloak" infra/keycloak/Dockerfile.k8s
grep -Fxq 'FROM ${KEYCLOAK_IMAGE} AS keycloak-base' infra/keycloak/Dockerfile.k8s
grep -Fxq 'FROM ${KEYCLOAK_RUNTIME_IMAGE} AS keycloak-dev' infra/keycloak/Dockerfile.k8s
grep -Fxq 'COPY --from=keycloak-base --chown=1000:0 /opt/keycloak /opt/keycloak' infra/keycloak/Dockerfile.k8s
grep -Fxq "FROM keycloak-dev AS keycloak-k8s" infra/keycloak/Dockerfile.k8s
grep -Fxq 'build_image projet-indiv26-prometheus:sec03-local -f infra/prometheus/Dockerfile' scripts/m7-build-images.sh
grep -Fxq 'build_image projet-indiv26-grafana:sec03-local -f infra/grafana/Dockerfile' scripts/m7-build-images.sh
grep -Fxq 'build_image projet-indiv26-postgres:sec03-local -f infra/postgres/Dockerfile' scripts/m7-build-images.sh
grep -Fxq 'build_image projet-indiv26-rabbitmq:sec03-local -f infra/rabbitmq/Dockerfile' scripts/m7-build-images.sh
grep -Fxq 'build_image projet-indiv26-keycloak:m7-local -f infra/keycloak/Dockerfile.k8s' scripts/m7-build-images.sh
grep -Fxq 'build_image projet-indiv26-minio:lot9b-local -f infra/minio/Dockerfile.server' scripts/m7-build-images.sh
grep -Fxq 'build_image projet-indiv26-minio-bootstrap:lot9b-local -f infra/minio/Dockerfile.mc-bootstrap' scripts/m7-build-images.sh
for path in infra/prometheus/Dockerfile infra/grafana/Dockerfile infra/postgres/Dockerfile infra/rabbitmq/Dockerfile infra/keycloak/Dockerfile.k8s infra/minio/Dockerfile.server infra/minio/Dockerfile.mc-bootstrap tests/load/Dockerfile.jmeter; do
  test -f "$path" && test ! -L "$path"
done

jq -cn --arg keycloak "$keycloak" --arg runtime "$runtime" '
  {include: [
    {name:"postgres", dockerfile:"infra/postgres/Dockerfile"},
    {name:"rabbitmq", dockerfile:"infra/rabbitmq/Dockerfile"},
    {name:"keycloak-upstream", image:$keycloak},
    {name:"keycloak-runtime-base", image:$runtime},
    {name:"keycloak-custom", dockerfile:"infra/keycloak/Dockerfile.k8s"},
    {name:"keycloak-compose", dockerfile:"infra/keycloak/Dockerfile.k8s", target:"keycloak-dev"},
    {name:"minio", dockerfile:"infra/minio/Dockerfile.server"},
    {name:"minio-init", dockerfile:"infra/minio/Dockerfile.mc-bootstrap"},
    {name:"prometheus", dockerfile:"infra/prometheus/Dockerfile"},
    {name:"grafana", dockerfile:"infra/grafana/Dockerfile"},
    {name:"jmeter", dockerfile:"tests/load/Dockerfile.jmeter"}
  ]}'
