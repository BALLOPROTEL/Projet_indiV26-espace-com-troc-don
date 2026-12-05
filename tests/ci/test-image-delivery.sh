#!/usr/bin/env bash
set -euo pipefail
export ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
mkdir -p bin reports/security/active-images
export PATH="$work/bin:$PATH"
export GITHUB_ACTIONS=true GITHUB_SHA=0123456789abcdef0123456789abcdef01234567
export GITHUB_RUN_ID=123 GITHUB_RUN_ATTEMPT=1 GITHUB_REPOSITORY=Owner/Repo GITHUB_REPOSITORY_OWNER=Owner
export GITHUB_EVENT_NAME=pull_request GITHUB_REF=refs/pull/42/merge
export TEST_ID=sha256:$(printf 'a%.0s' {1..64})
export OTHER_ID=sha256:$(printf 'b%.0s' {1..64})
export DIGEST=sha256:$(printf 'c%.0s' {1..64})
export CHILD=sha256:$(printf 'd%.0s' {1..64})
export ATTEST=sha256:$(printf 'e%.0s' {1..64})
export CASE=pass
source "$ROOT/scripts/m7-image-inventory.sh"
cat > bin/docker <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
case "$1" in
  image)
    [[ "$2 $3" == 'inspect --format' ]]
    if [[ "$4" == '{{.Os}}/{{.Architecture}}' ]]; then
      echo linux/amd64; exit 0
    fi
    id="$TEST_ID"
    if [[ "$CASE" == drift ]]; then id="$OTHER_ID"; fi
    printf '%s %s https://github.com/%s\n' "$id" "$GITHUB_SHA" "$GITHUB_REPOSITORY";;
  tag) [[ "$2" == "$TEST_ID" && "$3" == ghcr.io/owner/projet-indiv26-* ]];;
  push)
    printf '%s\n' "$2" >> pushes
    if [[ "$CASE" == push-error ]]; then exit 1; fi
    if [[ "$CASE" == missing-push-digest ]]; then exit 0; fi
    printf '%s: digest: %s size: 123\r\n' "${2##*:}" "$DIGEST" >&2;;
  buildx)
    [[ "$2 $3" == 'imagetools inspect' ]]
    if [[ "$4" == --raw ]]; then
      if [[ "$5" == *@"$DIGEST" && "$CASE" =~ ^(index|extra-platform|wrong-attestation|missing-platform)$ ]]; then
        os=linux
        attach="$CHILD"
        if [[ "$CASE" == missing-platform ]]; then os=windows; fi
        if [[ "$CASE" == wrong-attestation ]]; then attach="$OTHER_ID"; fi
        jq -nc --arg c "$CHILD" --arg a "$ATTEST" --arg os "$os" --arg attach "$attach" --arg x "$OTHER_ID" --arg scenario "$CASE" '{schemaVersion:2,manifests:([{digest:$c,platform:{os:$os,architecture:"amd64"}},{digest:$a,platform:{os:"unknown",architecture:"unknown"},annotations:{"vnd.docker.reference.type":"attestation-manifest","vnd.docker.reference.digest":$attach}}] + (if $scenario == "extra-platform" then [{digest:$x,platform:{os:"linux",architecture:"arm64"}}] else [] end))}'
      else
        [[ "$5" == *@"$DIGEST" || "$5" == *@"$CHILD" ]]
        id="$TEST_ID"
        if [[ "$CASE" == config-mismatch ]]; then id="$OTHER_ID"; fi
        printf '{"schemaVersion":2,"config":{"digest":"%s"}}\n' "$id"
      fi
    else
      [[ "$4 $5" == '--format {{json .Manifest}}' ]]
      if [[ "$CASE" == inspect-error ]]; then exit 1; fi
      digest="$DIGEST"
      if [[ "$CASE" == digest-mismatch ]]; then digest="$OTHER_ID"; fi
      printf '{"digest":"%s"}\n' "$digest"
    fi;;
  *) exit 1;;
esac
MOCK
chmod +x bin/docker
root=reports/security/active-images
summary="$root/results.tsv"
plan=reports/security/image-delivery/plan.tsv
published=reports/security/image-delivery/published.tsv
printf 'image\timage_id\trevision\tscan_source\tverdict\n' > "$summary"
for image in "${M7_APPLICATION_IMAGES[@]}"; do
  printf '%s\t%s\t%s\tscan\tPASS\n' "$image" "$TEST_ID" "$GITHUB_SHA" >> "$summary"
  printf '{"SchemaVersion":2,"ArtifactType":"container_image","Metadata":{"ImageID":"%s"},"Results":[{"Target":"fixture","Class":"os-pkgs","Type":"alpine"}]}\n' "$TEST_ID" > "$root/${image%%:*}.json"
done
cp "$summary" summary.original
report="$root/projet-indiv26-gateway.json"
cp "$report" report.original
run() { bash "$ROOT/scripts/ci-image-delivery.sh" "$1"; }
reject() { if "$@"; then echo '[FAIL] unexpected success'; exit 1; fi; }
run plan
[[ "$(wc -l < "$plan")" == 11 && ! -e pushes ]]
reject run publish
[[ ! -e pushes ]]
export GITHUB_EVENT_NAME=push GITHUB_REF=refs/heads/main
for mutation in missing-row stale-sha fail-verdict wrong-image malformed-report finding drift; do
  cp summary.original "$summary"
  cp report.original "$report"
  CASE=pass
  case "$mutation" in
    missing-row) sed -i '$d' "$summary";;
    stale-sha) sed -i "2s/$GITHUB_SHA/invalid/" "$summary";;
    fail-verdict) sed -i '2s/PASS$/FAIL/' "$summary";;
    wrong-image) sed -i '2s/gateway/web/' "$summary";;
    malformed-report) echo invalid > "$report";;
    finding) jq '.Results[0].Vulnerabilities=[{"Severity":"HIGH"}]' report.original > "$report";;
    drift) CASE=drift;;
  esac
  reject run plan
  [[ ! -e "$plan" && ! -e pushes ]]
  echo "[PASS] rejected $mutation"
done
CASE=pass
cp summary.original "$summary"
cp report.original "$report"
run plan
printf '\n' >> "$report"
reject run publish
[[ ! -e pushes && ! -e "$published" ]]
cp report.original "$report"
for CASE in push-error digest-mismatch config-mismatch missing-push-digest inspect-error extra-platform wrong-attestation missing-platform; do
  reject run publish
  [[ ! -e "$published" ]]
  echo "[PASS] rejected $CASE"
done
CASE=pass
rm -f pushes
run publish
[[ "$(wc -l < "$published")" == 11 && "$(wc -l < pushes)" == 10 ]]
[[ ! -e reports/security/image-delivery/published.partial.tsv ]]
CASE=index
rm -f pushes
run publish
[[ "$(wc -l < "$published")" == 11 && "$(wc -l < pushes)" == 10 ]]
[[ ! -e reports/security/image-delivery/published.partial.tsv ]]
echo 'Kind lab delivery policy: PASS (3 positive, 17 negative cases)'
