#!/usr/bin/env bash
# Strict scans of images built by the current Kind smoke in the same CI job.
# Do not pull or rebuild targets; infrastructure/Compose variants remain SEC-03.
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
summary="$output/results.tsv"
printf 'image\timage_id\trevision\tverdict\n' > "$summary"
failed=0
for image in "${M7_APPLICATION_IMAGES[@]}"; do
  name="${image%%:*}"
  report="$output/$name.json"
  rm -f -- "$report"
  id=unknown
  revision=unknown
  verdict=FAIL
  if identity="$(docker image inspect --format '{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")"; then
    read -r id revision <<< "$identity"
    if [[ "$id" =~ ^sha256:[0-9a-f]{64}$ && "$revision" == "$GITHUB_SHA" ]]; then
      if trivy image --image-src docker --scanners vuln --severity HIGH,CRITICAL \
          --vuln-type os,library --ignore-unfixed=false --exit-code 1 \
          --format json --output "$report" "$image"; then
        if jq -e --arg id "$id" '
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
        ' "$report" >/dev/null &&
          [[ "$(docker image inspect --format '{{.Id}}' "$image")" == "$id" ]]; then
          verdict=PASS
        fi
      fi
    fi
  fi
  if [[ "$verdict" != PASS ]]; then
    echo "[FAIL] Missing/mismatched image or report, scanner error, or HIGH/CRITICAL finding: $image" >&2
    failed=1
  fi
  printf '%s\t%s\t%s\t%s\n' "$image" "$id" "$revision" "$verdict" >> "$summary"
done
cat "$summary"
exit "$failed"
