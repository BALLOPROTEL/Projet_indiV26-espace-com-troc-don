#!/usr/bin/env bash
# Offline synthetic reports; no registry, credentials, or live dependency changes.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
policy=scripts/ci-pnpm-audit-policy.sh
clean='{"actions":[],"advisories":{},"metadata":{"totalDependencies":8,"vulnerabilities":{"info":0,"low":0,"moderate":0,"high":0,"critical":0}}}'
low="$(jq -c '.advisories={"1":{"severity":"moderate"}} | .metadata.vulnerabilities.moderate=2' <<< "$clean")"

check() {
  local name="$1" expected="$2" status="$3" payload="$4"
  printf '%s\n' "$payload" > "$tmp/report.json"
  local actual=FAIL
  if bash "$policy" "$tmp/report.json" "$status" > "$tmp/output" 2>&1; then actual=PASS; fi
  if [[ "$actual" != "$expected" ]]; then
    echo "[FAIL] $name: expected $expected, got $actual" >&2
    cat "$tmp/output" >&2
    exit 1
  fi
}
check 'complete clean audit' PASS 0 "$clean"
check 'lower findings with status 0' PASS 0 "$low"
check 'explained status 1' PASS 1 "$low"
check 'unexplained status 1' FAIL 1 "$clean"
check 'technical status 2' FAIL 2 "$clean"
check 'signal exit' FAIL 137 "$clean"
check 'malformed status' FAIL x "$clean"
check 'empty report' FAIL 0 ''
check 'invalid JSON' FAIL 0 '{'
check 'multiple JSON documents' FAIL 0 "$clean $clean"
check 'no metadata' FAIL 0 '{}'
check 'registry error' FAIL 0 "$(jq -c '.error={"code":"ERR_PNPM_AUDIT_BAD_RESPONSE"}' <<< "$clean")"
check 'missing count' FAIL 0 "$(jq -c 'del(.metadata.vulnerabilities.high)' <<< "$clean")"
check 'non-numeric count' FAIL 0 "$(jq -c '.metadata.vulnerabilities.high="0"' <<< "$clean")"
check 'negative count' FAIL 0 "$(jq -c '.metadata.vulnerabilities.low=-1' <<< "$clean")"
check 'fractional count' FAIL 0 "$(jq -c '.metadata.vulnerabilities.low=0.5' <<< "$clean")"
check 'empty dependency graph' FAIL 0 "$(jq -c '.metadata.totalDependencies=0' <<< "$clean")"
check 'invalid advisories' FAIL 0 "$(jq -c '.advisories=[]' <<< "$clean")"
check 'high count' FAIL 0 "$(jq -c '.metadata.vulnerabilities.high=1' <<< "$clean")"
check 'critical count' FAIL 1 "$(jq -c '.metadata.vulnerabilities.critical=1' <<< "$clean")"
check 'high advisory contradicting counts' FAIL 0 "$(jq -c '.advisories={"1":{"severity":"high"}}' <<< "$low")"
check 'unknown advisory severity' FAIL 0 "$(jq -c '.advisories={"1":{"severity":"unknown"}}' <<< "$low")"
check 'lower counts without advisories' FAIL 1 "$(jq -c '.advisories={}' <<< "$low")"
check 'advisories without counts' FAIL 0 "$(jq -c '.metadata.vulnerabilities.moderate=0' <<< "$low")"
if bash "$policy" "$tmp/missing.json" 0 >/dev/null 2>&1; then
  echo '[FAIL] Missing audit report accepted' >&2; exit 1
fi
echo 'J06 pnpm audit policy: 25 synthetic cases PASS'
