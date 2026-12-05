#!/usr/bin/env bash
# Deliver only the exact Kind lab images tested and scanned by this Build job.
set -euo pipefail
mode="${1:-}"
[[ "$mode" == plan || "$mode" == publish ]]
[[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_SHA:-}" =~ ^[0-9a-f]{40}$ &&
   "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ && "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]+$ &&
   "${GITHUB_REPOSITORY:-}" =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ &&
   "${GITHUB_REPOSITORY_OWNER:-}" == "${GITHUB_REPOSITORY%%/*}" ]]
if [[ "$mode" == publish ]]; then
  [[ "${GITHUB_EVENT_NAME:-}" == push && "${GITHUB_REF:-}" == refs/heads/main ]]
fi
source "$(dirname "${BASH_SOURCE[0]}")/m7-image-inventory.sh"
source "$(dirname "${BASH_SOURCE[0]}")/ci-image-report-policy.sh"
[[ "${#M7_APPLICATION_IMAGES[@]}" == 10 && "${#M6_APPLICATION_SERVICES[@]}" == 10 ]]
root=reports/security/active-images
output=reports/security/image-delivery
mkdir -p "$output"
plan="$output/plan.tsv"
published="$output/published.tsv"
partial="$output/published.partial.tsv"
rm -f -- "$published" "$partial"
if [[ "$mode" == plan ]]; then rm -f -- "$plan"; fi
work="$(mktemp "$output/plan.XXXXXX")"
trap 'rm -f -- "$work"' EXIT
registry="ghcr.io/${GITHUB_REPOSITORY_OWNER,,}"
tag="kind-lab-sha-${GITHUB_SHA}-run-${GITHUB_RUN_ID}-a${GITHUB_RUN_ATTEMPT}"
[[ "${#tag}" -le 128 ]]
identity_format='{{.Id}} {{index .Config.Labels "org.opencontainers.image.revision"}} {{index .Config.Labels "org.opencontainers.image.source"}}'
check_identity() {
  [[ "$(docker image inspect --format "$identity_format" "$1")" == "$2 $GITHUB_SHA https://github.com/$GITHUB_REPOSITORY" ]]
}
mapfile -t rows < "$root/results.tsv"
[[ "${#rows[@]}" == 11 && "${rows[0]}" == $'image\timage_id\trevision\tscan_source\tverdict' ]]
printf 'local_image\timage_id\trevision\trun_id\tattempt\treport_sha256\tregistry_ref\n' > "$work"
for i in "${!M7_APPLICATION_IMAGES[@]}"; do
  image="${M7_APPLICATION_IMAGES[i]}"
  service="${M6_APPLICATION_SERVICES[i]}"
  [[ "$service" =~ ^[a-z][a-z0-9-]+$ ]]
  IFS=$'\t' read -r actual id revision source verdict <<< "${rows[i+1]}"
  [[ "$actual" == "$image" && "$id" =~ ^sha256:[0-9a-f]{64}$ &&
     "$revision" == "$GITHUB_SHA" && "$source" == scan && "$verdict" == PASS &&
     "${rows[i+1]}" == "$image"$'\t'"$id"$'\t'"$GITHUB_SHA"$'\t'scan$'\t'PASS ]]
  check_identity "$image" "$id"
  report="$root/${image%%:*}.json"
  validate_report "$id" "$report"
  hash="$(sha256sum "$report" | cut -d ' ' -f1)"
  [[ "$hash" =~ ^[0-9a-f]{64}$ ]]
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$image" "$id" "$GITHUB_SHA" \
    "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" "$hash" "$registry/projet-indiv26-$service:$tag" >> "$work"
done
if [[ "$mode" == plan ]]; then
  mv -- "$work" "$plan"
  echo 'Kind lab delivery plan: PASS (10 images; no publication)'
  exit 0
fi
# Revalidate the complete plan before any push; retain partial progress on error.
cmp -s "$work" "$plan"
printf 'registry_ref\tmanifest_digest\timage_id\treport_sha256\n' > "$partial"
while IFS=$'\t' read -r image id revision run attempt hash target; do
  check_identity "$image" "$id"
  [[ "$(sha256sum "$root/${image%%:*}.json" | cut -d ' ' -f1)" == "$hash" ]]
  docker tag "$id" "$target"
  check_identity "$target" "$id"
  pushed="$(docker push "$target")"
  digest="$(sed -nE 's/^.*digest: (sha256:[0-9a-f]{64}) size: [0-9]+[[:space:]]*$/\1/p' <<< "$pushed")"
  [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]
  remote="$(docker buildx imagetools inspect "$target")"
  actual="$(sed -nE 's/^Digest:[[:space:]]+(sha256:[0-9a-f]{64})[[:space:]]*$/\1/p' <<< "$remote")"
  [[ "$actual" == "$digest" ]]
  # The manifest digest identifies the registry object, not the local config ID.
  # Check the registry manifest points at precisely the scanned config ID.
  docker buildx imagetools inspect --raw "${target%:*}@$digest" |
    jq -e --arg id "$id" '.schemaVersion == 2 and .config.digest == $id' >/dev/null
  printf '%s\t%s\t%s\t%s\n' "$target" "$digest" "$id" "$hash" >> "$partial"
  echo "Published and verified $target@$digest"
done < <(tail -n +2 "$plan")
[[ "$(wc -l < "$partial")" == 11 ]]
mv -- "$partial" "$published"
echo 'Kind lab delivery: PASS (10 registry manifests verified)'
