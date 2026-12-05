#!/usr/bin/env bash
# Capture the actual container image IDs before the isolated Compose smoke exits.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_SHA:-}" =~ ^[0-9a-f]{40}$ &&
   "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ && "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]+$ &&
   "${COMPOSE_PROJECT_NAME:-}" == projet-indiv26-m6-ci ]] || {
  echo "[FAIL] Compose image capture requires the isolated CI context." >&2
  exit 1
}
source "$(dirname "${BASH_SOURCE[0]}")/m7-image-inventory.sh"
mkdir -p reports/security
manifest=reports/security/compose-images.tsv
rm -f -- "$manifest" "$manifest.tmp"
trap 'rm -f -- "$manifest.tmp"' EXIT
printf '%s\t%s\t%s\n' "$GITHUB_SHA" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" > "$manifest.tmp"
for service in "${M6_APPLICATION_SERVICES[@]}"; do
  cid="$(docker compose -f compose.yaml ps -a -q "$service")"
  [[ "$cid" =~ ^[0-9a-f]{12,64}$ ]]
  info="$(docker inspect --type container --format '{{json .}}' "$cid")"
  id="$(jq -er --arg service "$service" --arg project "$COMPOSE_PROJECT_NAME" '
    select(.Config.Labels["com.docker.compose.project"] == $project and
           .Config.Labels["com.docker.compose.service"] == $service and
           .Config.Labels["com.docker.compose.oneoff"] == "False") |
    select(if ($service | endswith("-migrate"))
      then .State.Status == "exited" and .State.ExitCode == 0
      else .State.Status == "running" end) | .Image
  ' <<< "$info")"
  [[ "$id" =~ ^sha256:[0-9a-f]{64}$ ]]
  [[ "$(docker image inspect --format '{{.Id}}' "$id")" == "$id" ]]
  docker tag "$id" "projet-indiv26-compose-ci:$service"
  printf '%s\t%s\n' "$service" "$id" >> "$manifest.tmp"
done
mv -- "$manifest.tmp" "$manifest"
echo "SIMP-03 Compose image capture: PASS (${#M6_APPLICATION_SERVICES[@]} containers)"
