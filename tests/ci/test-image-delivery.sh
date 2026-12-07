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
export LAYER=sha256:$(printf 'f%.0s' {1..64})
export CONFIG_ID="$TEST_ID"
export CASE=pass
source "$ROOT/scripts/m7-image-inventory.sh"
cat > bin/docker <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
# Deterministic raw OCI bytes and actual content hashes, not fabricated digests.
config="$TEST_ID"
case "$CASE" in index-id|layer-mismatch|platform-mismatch|bad-root|bad-child) config="$CONFIG_ID";; config-mismatch) config="$OTHER_ID";; esac
child_json="$(jq -nc --arg id "$config" --arg layer "$LAYER" '{schemaVersion:2,config:{digest:$id},layers:[{digest:$layer}]}')"
child="sha256:$(printf '%s' "$child_json" | sha256sum | cut -d ' ' -f1)"
root_json="$child_json"
case "$CASE" in
  index|index-id|extra-platform|wrong-attestation|missing-platform|layer-mismatch|platform-mismatch|bad-root|bad-child)
    os=linux
    attach="$child"
    if [[ "$CASE" == missing-platform ]]; then os=windows; fi
    if [[ "$CASE" == wrong-attestation ]]; then attach="$OTHER_ID"; fi
    root_json="$(jq -nc --arg c "$child" --arg a "$ATTEST" --arg os "$os" --arg attach "$attach" --arg x "$OTHER_ID" --arg scenario "$CASE" '{schemaVersion:2,manifests:([{digest:$c,platform:{os:$os,architecture:"amd64"}},{digest:$a,platform:{os:"unknown",architecture:"unknown"},annotations:{"vnd.docker.reference.type":"attestation-manifest","vnd.docker.reference.digest":$attach}}] + (if $scenario == "extra-platform" then [{digest:$x,platform:{os:"linux",architecture:"arm64"}}] else [] end))}')";;
esac
root_digest="sha256:$(printf '%s' "$root_json" | sha256sum | cut -d ' ' -f1)"
case "$1" in
  fixture-id) printf '%s\n' "$root_digest";;
  image)
    [[ "$2 $3" == 'inspect --format' ]]
    if [[ "$4" == '{{.Os}}/{{.Architecture}}' ]]; then
      echo linux/amd64; exit 0
    fi
    id="$TEST_ID"
    if [[ "$CASE" == drift || ( "$CASE" == retry-drift && -s pushes ) ]]; then id="$OTHER_ID"; fi
    printf '%s %s https://github.com/%s\n' "$id" "$GITHUB_SHA" "$GITHUB_REPOSITORY";;
  tag) [[ "$2" == "$TEST_ID" && "$3" == ghcr.io/owner/projet-indiv26-* ]];;
  push)
    printf '%s\n' "$2" >> pushes
    if [[ "$CASE" == push-error ]]; then echo 'unrelated push failure' >&2; exit 1; fi
    count="$(grep -Fxc -- "$2" pushes)"
    if [[ "$CASE" == denied-always || "$CASE" == retry-drift ||
          ( "$CASE" == denied-twice && "$count" -le 2 ) ||
          ( ( "$CASE" == denied-once || "$CASE" == denied-then-digest-mismatch ) && "$count" == 1 ) ]]; then
      printf 'error from registry: denied\r\ndenied\r\n' >&2
      exit 1
    fi
    if [[ "$CASE" == missing-push-digest ]]; then exit 0; fi
    printf '%s: digest: %s size: 123\r\n' "${2##*:}" "$root_digest" >&2;;
  buildx)
    [[ "$2 $3" == 'imagetools inspect' ]]
    if [[ "$4" == --raw ]]; then
      if [[ "$5" == *@"$root_digest" ]]; then
        printf '%s' "$root_json"
        if [[ "$CASE" == bad-root ]]; then printf '\n'; fi
      elif [[ "$5" == *@"$child" ]]; then
        printf '%s' "$child_json"
        if [[ "$CASE" == bad-child ]]; then printf '\n'; fi
      else exit 1; fi
    else
      [[ "$4 $5" == '--format {{json .Manifest}}' ]]
      if [[ "$CASE" == inspect-error ]]; then exit 1; fi
      digest="$root_digest"
      if [[ "$CASE" == digest-mismatch || "$CASE" == denied-then-digest-mismatch ]]; then digest="$OTHER_ID"; fi
      printf '{"digest":"%s"}\n' "$digest"
    fi;;
  *) exit 1;;
esac
MOCK
cat > bin/sleep <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
[[ "$#" == 1 && ( "$1" == 10 || "$1" == 30 ) ]]
printf '%s\n' "$1" >> waits
MOCK
chmod +x bin/docker bin/sleep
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
# Denials are bounded per image, preserve evidence and never retry identity errors.
for CASE in denied-once denied-twice; do
  rm -f pushes waits
  run publish
  expected=2
  if [[ "$CASE" == denied-twice ]]; then expected=3; fi
  [[ "$(wc -l < "$published")" == 11 && "$(wc -l < pushes)" == $((10*expected)) ]]
  [[ "$(wc -l < waits)" == $((10*(expected-1))) && "$(grep -cx 10 waits)" == 10 ]]
  if [[ "$expected" == 3 ]]; then [[ "$(grep -cx 30 waits)" == 10 ]]; fi
  for image in "${M7_APPLICATION_IMAGES[@]}"; do
    evidence="reports/security/image-delivery/registry/${image%%:*}"
    grep -q '^error from registry: denied' "$evidence/push-attempt-1.log"
    cmp -s "$evidence/push-attempt-$expected.log" "$evidence/push.log"
    if [[ "$expected" == 2 ]]; then [[ ! -e "$evidence/push-attempt-3.log" ]]; fi
  done
  echo "[PASS] recovered $CASE"
done
for CASE in denied-always retry-drift denied-then-digest-mismatch; do
  rm -f pushes waits
  reject run publish
  [[ ! -e "$published" ]]
  case "$CASE" in
    denied-always) [[ "$(wc -l < pushes)" == 3 && "$(cat waits)" == $'10\n30' ]];;
    retry-drift) [[ "$(wc -l < pushes)" == 1 && "$(cat waits)" == 10 ]];;
    denied-then-digest-mismatch) [[ "$(wc -l < pushes)" == 2 && "$(cat waits)" == 10 ]];;
  esac
  echo "[PASS] rejected $CASE"
done
# Reproduce the actual containerd identity: scanned ID is the root OCI index.
CASE=index-id
export TEST_ID="$(docker fixture-id)"
printf 'image\timage_id\trevision\tscan_source\tverdict\n' > "$summary"
for image in "${M7_APPLICATION_IMAGES[@]}"; do
  printf '%s\t%s\t%s\tscan\tPASS\n' "$image" "$TEST_ID" "$GITHUB_SHA" >> "$summary"
  jq -nc --arg id "$TEST_ID" --arg layer "$LAYER" '{SchemaVersion:2,ArtifactType:"container_image",Metadata:{ImageID:$id,ImageConfig:{os:"linux",architecture:"amd64"},Layers:[{Digest:$layer}]},Results:[{Target:"fixture",Class:"os-pkgs",Type:"alpine"}]}' > "$root/${image%%:*}.json"
done
run plan
rm -f pushes
run publish
[[ "$(wc -l < "$published")" == 11 && "$(wc -l < pushes)" == 10 ]]
grep -qx manifest-identity reports/security/image-delivery/registry/projet-indiv26-gateway/identity.txt
cp "$report" report.index
for CASE in bad-root bad-child layer-mismatch platform-mismatch; do
  cp report.index "$report"
  case "$CASE" in
    layer-mismatch) jq --arg bad "$OTHER_ID" '.Metadata.Layers[0].Digest=$bad' report.index > "$report";;
    platform-mismatch) jq '.Metadata.ImageConfig.architecture="arm64"' report.index > "$report";;
  esac
  run plan
  reject run publish
  [[ ! -e "$published" ]]
  echo "[PASS] rejected $CASE"
done
echo 'Kind lab delivery policy: PASS (6 positive, 24 negative cases)'
