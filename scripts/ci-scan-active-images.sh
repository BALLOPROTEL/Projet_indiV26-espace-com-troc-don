#!/usr/bin/env bash
# Strict scans of images built by the current Kind smoke in the same CI job.
# Do not pull or rebuild targets; infrastructure remains SEC-03.
set -euo pipefail

[[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_SHA:-}" =~ ^[0-9a-f]{40}$ ]] || {
  echo "[FAIL] Active image scan requires the CI revision." >&2
  exit 1
}

source "$(dirname "${BASH_SOURCE[0]}")/m7-image-inventory.sh"
command -v trivy >/dev/null
command -v jq >/dev/null
output=reports/security/active-images
mkdir -p "$output"
declare -A clean_reports=()
failed=0
validate_report() {
  jq -e --arg id "${1}" '
          .SchemaVersion == 2 and .ArtifactType == "container_image" and
          .Metadata.ImageID == $id and
          (.Results | type == "array" and length > 0) and
          all(.Results[];
            type == "object" and
            (.Target | type == "string" and length > 0) and
            (.Class == "os-pkgs" or .Class == "lang-pkgs") and
            (.Type | type == "string" and length > 0) and
            (if has("Vulnerabilities") then
              (.Vulnerabilities | type == "array" and length == 0)
             else true end)
          )
        ' "${2}" >/dev/null
}
scan_one() {
  local image="$1" id="$2" report="$3" verdict=FAIL source=scan
  rm -f -- "$report"
  if [[ "$id" =~ ^sha256:[0-9a-f]{64}$ ]] &&
     [[ "$(docker image inspect --format '{{.Id}}' "$image")" == "$id" ]]; then
    if [[ "$image" == projet-indiv26-compose-ci:* && -n "${clean_reports[$id]:-}" ]]; then
      source=reused
      cp -- "${clean_reports[$id]}" "$report"
    elif ! trivy image --image-src docker --scanners vuln --severity HIGH,CRITICAL \
        --vuln-type os,library --ignore-unfixed=false --exit-code 1 \
        --format json --output "$report" "$image"; then
      source=error
    fi
    if [[ "$source" != error ]] && validate_report "$id" "$report" &&
       [[ "$(docker image inspect --format '{{.Id}}' "$image")" == "$id" ]]; then
      verdict=PASS
      clean_reports[$id]="$report"
    fi
  fi
  if [[ "$verdict" != PASS ]]; then
    echo "[FAIL] Missing/mismatched image or report, scanner error, or HIGH/CRITICAL finding: $image" >&2
    failed=1
  fi
  printf '%s\t%s\t%s\t%s\t%s\n' "$image" "$id" "$GITHUB_SHA" "$source" "$verdict" >> "$summary"
}

summary="$output/results.tsv"
printf 'image\timage_id\trevision\tscan_source\tverdict\n' > "$summary"
for image in "${M7_APPLICATION_IMAGES[@]}"; do
  id=unknown
  if identity="$(docker image inspect --format '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")"; then
    read -r candidate revision <<< "$identity"
    if [[ "$revision" == "$GITHUB_SHA" ]]; then id="$candidate"; fi
  fi
  scan_one "$image" "$id" "$output/${image%%:*}.json"
done
cat "$summary"

if [[ "${CI_SCAN_COMPOSE:-false}" == true ]]; then
  [[ "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ && "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]+$ ]]
  mapfile -t rows < reports/security/compose-images.tsv
  [[ "${#rows[@]}" == $(("${#M6_APPLICATION_SERVICES[@]}" + 1)) ]]
  [[ "${rows[0]}" == "$GITHUB_SHA"$'\t'"$GITHUB_RUN_ID"$'\t'"$GITHUB_RUN_ATTEMPT" ]]
  # Validate the entire manifest before accepting any Compose evidence.
  for i in "${!M6_APPLICATION_SERVICES[@]}"; do
    IFS=$'\t' read -r service id <<< "${rows[i+1]}"
    [[ "$service" == "${M6_APPLICATION_SERVICES[i]}" && "$id" =~ ^sha256:[0-9a-f]{64}$ ]]
    [[ "${rows[i+1]}" == "$service"$'\t'"$id" ]]
  done
  mkdir -p "$output/compose"
  summary="$output/compose/results.tsv"
  printf 'image\timage_id\trevision\tscan_source\tverdict\n' > "$summary"
  for i in "${!M6_APPLICATION_SERVICES[@]}"; do
    IFS=$'\t' read -r service id <<< "${rows[i+1]}"
    scan_one "projet-indiv26-compose-ci:$service" "$id" "$output/compose/$service.json"
  done
  cat "$summary"
fi
exit "$failed"
