#!/usr/bin/env bash
# Scan the declared source recipe or freshly pulled reference, not a deployment.
# Every image must be identifiable and have a complete clean strict report.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_SHA:-}" =~ ^[0-9a-f]{40}$ ]]
[[ "${MATRIX_NAME:-}" =~ ^[a-z0-9-]+$ ]]
source scripts/ci-image-report-policy.sh
out=reports/container-security
mkdir -p "$out"
ref="sec03-ci:${MATRIX_NAME}"
if [[ -n "${DOCKERFILE:-}" && -z "${UPSTREAM_IMAGE:-}" ]]; then
  case "$DOCKERFILE" in
    infra/prometheus/Dockerfile|infra/grafana/Dockerfile|infra/postgres/Dockerfile|infra/rabbitmq/Dockerfile|infra/keycloak/Dockerfile.k8s|infra/minio/Dockerfile.server|infra/minio/Dockerfile.mc-bootstrap|tests/load/Dockerfile.jmeter) ;;
    *) echo "[FAIL] Unexpected infrastructure build recipe" >&2; exit 1;;
  esac
  target_args=()
  if [[ -n "${BUILD_TARGET:-}" ]]; then
    [[ "$MATRIX_NAME" == keycloak-compose && "$DOCKERFILE" == infra/keycloak/Dockerfile.k8s && "$BUILD_TARGET" == keycloak-dev ]]
    target_args=(--target "$BUILD_TARGET")
  else
    [[ "$MATRIX_NAME" != keycloak-compose ]]
  fi
  docker build --pull --label "org.opencontainers.image.revision=$GITHUB_SHA" "${target_args[@]}" -f "$DOCKERFILE" -t "$ref" .
  [[ "$(docker image inspect --format '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$ref")" == "$GITHUB_SHA" ]]
elif [[ -z "${DOCKERFILE:-}" && -n "${UPSTREAM_IMAGE:-}" && -z "${BUILD_TARGET:-}" ]]; then
  docker pull "$UPSTREAM_IMAGE"
  docker tag "$UPSTREAM_IMAGE" "$ref"
else
  echo "[FAIL] Invalid inventory entry" >&2
  exit 1
fi
id="$(docker image inspect --format '{{.Id}}' "$ref")"
[[ "$id" =~ ^sha256:[0-9a-f]{64}$ ]]
docker image inspect --format 'id={{.Id}} digests={{json .RepoDigests}} architecture={{.Architecture}}' "$ref" > "$out/image-identity.txt"
printf '%s\n' "$GITHUB_SHA" > "$out/revision.txt"
printf '%s\n' "${DOCKERFILE:-${UPSTREAM_IMAGE:-}}" > "$out/source.txt"
printf '%s\n' "${BUILD_TARGET:-}" > "$out/build-target.txt"
trivy --version > "$out/trivy-version.txt"
status=0
trivy image --image-src docker --scanners vuln --severity HIGH,CRITICAL \
  --vuln-type os,library --ignore-unfixed=false --ignorefile /dev/null --exit-code 1 \
  --format json --output "$out/trivy.json" "$ref" || status=$?
if [[ -s "$out/trivy.json" ]]; then
  jq -e --arg id "$id" '.SchemaVersion == 2 and .ArtifactType == "container_image" and .Metadata.ImageID == $id and (.Results | type == "array" and length > 0)' "$out/trivy.json" >/dev/null
  jq '[.Results[]? | .Vulnerabilities[]? |
    {id:.VulnerabilityID, package:.PkgName, installed:.InstalledVersion, fixed:(.FixedVersion // ""), severity:.Severity}] |
    group_by([.id,.package,.installed,.fixed,.severity]) |
    map(.[0] + {occurrences:length})' "$out/trivy.json" > "$out/findings.json"
  jq -c '.[]' "$out/findings.json"
fi
[[ "$status" == 0 ]]
validate_report "$id" "$out/trivy.json"
[[ "$(docker image inspect --format '{{.Id}}' "$ref")" == "$id" ]]
printf '%s\t%s\t%s\tPASS\n' "$MATRIX_NAME" "$id" "$GITHUB_SHA" > "$out/verdict.tsv"
