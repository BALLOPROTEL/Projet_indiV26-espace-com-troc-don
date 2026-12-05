#!/usr/bin/env bash
# Exercise real capture, manifest validation and scan policy against fake Docker/Trivy.
set -euo pipefail
export MOCK_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
mkdir bin
export PATH="$work/bin:$PATH"
export GITHUB_ACTIONS=true GITHUB_SHA=0123456789abcdef0123456789abcdef01234567
export GITHUB_RUN_ID=123 GITHUB_RUN_ATTEMPT=1 COMPOSE_PROJECT_NAME=projet-indiv26-m6-ci
export CI_SCAN_COMPOSE=true
export KIND_ID=sha256:$(printf 'a%.0s' {1..64})
export OTHER_ID=sha256:$(printf 'b%.0s' {1..64})
export TEST_SCENARIO=pass
cat > bin/docker <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
source "$MOCK_ROOT/scripts/m7-image-inventory.sh"
image_id() {
  if [[ "$1" == gateway ]]; then echo "$KIND_ID"; else echo "$OTHER_ID"; fi
}
case "$1" in
  compose)
    [[ "$2 $3 $4 $5 $6" == '-f compose.yaml ps -a -q' ]]
    for i in "${!M6_APPLICATION_SERVICES[@]}"; do
      if [[ "${M6_APPLICATION_SERVICES[i]}" == "$7" ]]; then
        if [[ "$7" == gateway ]]; then
          case "$TEST_SCENARIO" in
            missing) exit 0;;
            multiple) printf '%064x\n' 1 2; exit 0;;
          esac
        fi
        printf '%064x\n' "$((i+1))"
        exit 0
      fi
    done
    exit 1;;
  inspect)
    [[ "$2 $3 $4 $5" == '--type container --format {{json .}}' ]]
    i=$((16#$6 - 1))
    service="${M6_APPLICATION_SERVICES[i]}"
    project="$COMPOSE_PROJECT_NAME"
    status=running
    code=0
    oneoff=False
    id="$(image_id "$service")"
    if [[ "$service" == *-migrate ]]; then
      status=exited
      if [[ "$TEST_SCENARIO" == failed-migration ]]; then code=1; fi
    fi
    if [[ "$service" == gateway ]]; then
      case "$TEST_SCENARIO" in
        wrong-project) project=other;;
        wrong-service) service=other;;
        oneoff) oneoff=True;;
        stopped) status=exited;;
        missing-id) id=invalid;;
      esac
    fi
    jq -nc --arg project "$project" --arg service "$service" --arg oneoff "$oneoff" \
      --arg status "$status" --argjson code "$code" --arg id "$id" \
      '{Config:{Labels:{"com.docker.compose.project":$project,"com.docker.compose.service":$service,"com.docker.compose.oneoff":$oneoff}},State:{Status:$status,ExitCode:$code},Image:$id}';;
  image)
    [[ "$2 $3" == 'inspect --format' ]]
    case "$5" in
      sha256:*) echo "$5";;
      projet-indiv26-compose-ci:*)
        service="${5#*:}"
        if [[ "$service" == web && "$TEST_SCENARIO" == tag-drift ]]; then
          echo "$KIND_ID"
        else image_id "$service"; fi;;
      *) if [[ "$4" == '{{.Id}}' ]]; then echo "$KIND_ID"; else echo "$KIND_ID $GITHUB_SHA"; fi;;
    esac;;
  tag)
    [[ "$3" == projet-indiv26-compose-ci:* ]]
    [[ "$2" == "$(image_id "${3#*:}")" ]];;
  *) exit 1;;
esac
MOCK
cat > bin/trivy <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
[[ "$*" == *'--image-src docker --scanners vuln --severity HIGH,CRITICAL --vuln-type os,library --ignore-unfixed=false --exit-code 1 --format json --output '* ]]
report="${@: -2:1}"
image="${@: -1}"
id="$(docker image inspect --format '{{.Id}}' "$image")"
printf '%s\n' "$image" >> scan.log
if [[ "$id" == "$OTHER_ID" && "$TEST_SCENARIO" == scanner-error ]]; then exit 2; fi
printf '{"SchemaVersion":2,"ArtifactType":"container_image","Metadata":{"ImageID":"%s"},"Results":[{"Target":"fixture","Class":"os-pkgs","Type":"alpine"}]}\n' "$id" > "$report"
MOCK
chmod +x bin/docker bin/trivy
capture() { bash "$MOCK_ROOT/scripts/ci-capture-compose-images.sh"; }
scan() { bash "$MOCK_ROOT/scripts/ci-scan-active-images.sh"; }
manifest=reports/security/compose-images.tsv
summary=reports/security/active-images/compose/results.tsv
capture
[[ "$(wc -l < "$manifest")" == 11 ]]
cp "$manifest" original.tsv
scan
[[ "$(grep -c $'\tPASS$' "$summary")" == 10 ]]
[[ "$(grep -c $'\treused\tPASS$' "$summary")" == 9 ]]
[[ "$(grep -c $'\tscan\tPASS$' "$summary")" == 1 ]]
[[ "$(wc -l < scan.log)" == 11 ]]
echo '[PASS] exact-ID reuse and distinct variant scan'
for TEST_SCENARIO in missing multiple wrong-project wrong-service oneoff stopped failed-migration missing-id; do
  cp original.tsv "$manifest"
  if capture; then echo "[FAIL] capture accepted $TEST_SCENARIO"; exit 1; fi
  [[ ! -e "$manifest" ]]
  echo "[PASS] capture rejected $TEST_SCENARIO"
done
TEST_SCENARIO=pass
for mutation in missing stale truncated wrong-service bad-id extra-row; do
  cp original.tsv "$manifest"
  case "$mutation" in
    missing) rm "$manifest";;
    stale) sed -i '1s/\t1$/\t2/' "$manifest";;
    truncated) sed -i '$d' "$manifest";;
    wrong-service) sed -i '2s/^gateway/web/' "$manifest";;
    bad-id) sed -i '2s/sha256:/invalid:/' "$manifest";;
    extra-row) printf 'extra\t%s\n' "$KIND_ID" >> "$manifest";;
  esac
  if scan > rejected.log 2>&1; then echo "[FAIL] accepted $mutation"; exit 1; fi
  echo "[PASS] scan rejected $mutation manifest"
done
cp original.tsv "$manifest"
for TEST_SCENARIO in tag-drift scanner-error; do
  if scan > rejected.log 2>&1; then echo "[FAIL] accepted $TEST_SCENARIO"; exit 1; fi
  grep -q $'\tFAIL$' "$summary"
  echo "[PASS] scan rejected $TEST_SCENARIO"
done
echo 'Compose image evidence policy: PASS (1 positive, 16 negative cases)'
