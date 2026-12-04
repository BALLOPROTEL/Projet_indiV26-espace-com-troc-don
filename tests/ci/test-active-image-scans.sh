#!/usr/bin/env bash
# Offline contract tests: fake only Docker/Trivy; run actual policy and jq.
set -euo pipefail
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"
mkdir bin
export PATH="$work/bin:$PATH"
export GITHUB_ACTIONS=true GITHUB_SHA=0123456789abcdef0123456789abcdef01234567
export TEST_ID=sha256:$(printf 'a%.0s' {1..64})
export TEST_SCENARIO=pass
cat > bin/docker <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
[[ "$1" == image && "$2" == inspect && "$3" == --format ]]
case "$4" in
  '{{.Id}}') echo "$TEST_ID";;
  *)
    if [[ "$5" == projet-indiv26-gateway:m7-local ]]; then
      case "$TEST_SCENARIO" in
        missing-image) exit 1;;
        wrong-revision) echo "$TEST_ID stale"; exit 0;;
      esac
    fi
    echo "$TEST_ID $GITHUB_SHA";;
esac
MOCK
cat > bin/trivy <<'MOCK'
#!/usr/bin/env bash
set -euo pipefail
[[ "$*" == *'--image-src docker --scanners vuln --severity HIGH,CRITICAL --vuln-type os,library --ignore-unfixed=false --exit-code 1 --format json --output '* ]]
report="${@: -2:1}"
image="${@: -1}"
id="$TEST_ID"
vulns='[]'
if [[ "$image" == projet-indiv26-gateway:m7-local ]]; then
  case "$TEST_SCENARIO" in
    missing-report) exit 0;;
    malformed) echo invalid > "$report"; exit 0;;
    wrong-id) id=sha256:wrong;;
    finding) vulns='[{"Severity":"HIGH"}]';;
    scanner-error) exit 2;;
  esac
fi
printf '{"SchemaVersion":2,"ArtifactType":"container_image","Metadata":{"ImageID":"%s"},"Results":[{"Vulnerabilities":%s}]}\n' "$id" "$vulns" > "$report"
MOCK
chmod +x bin/docker bin/trivy
run_policy() { bash "$root/scripts/ci-scan-active-images.sh" > run.log 2>&1; }
run_policy
summary=reports/security/active-images/results.tsv
[[ "$(grep -c $'\tPASS$' "$summary")" == 10 ]]
[[ "$(wc -l < "$summary")" == 11 ]]
for TEST_SCENARIO in missing-image wrong-revision missing-report malformed wrong-id finding scanner-error; do
  if run_policy; then echo "[FAIL] accepted $TEST_SCENARIO"; exit 1; fi
  [[ "$(grep -c $'\tPASS$' "$summary")" == 9 ]]
  [[ "$(grep -c $'\tFAIL$' "$summary")" == 1 ]]
done
if GITHUB_SHA=invalid run_policy; then echo "[FAIL] accepted invalid CI SHA"; exit 1; fi
echo "Active image scan policy: PASS (10 targets, 8 fail-closed cases)"
