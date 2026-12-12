#!/usr/bin/env bash
# Shared fail-closed policy for pnpm audit reports. Scope is selected by the caller.
set -euo pipefail

[[ "$#" == 2 ]] || { echo 'Usage: ci-pnpm-audit-policy.sh REPORT EXIT_STATUS' >&2; exit 1; }
report="$1"
status="$2"
case "$status" in
  0|1) ;;
  *) echo '[FAIL] pnpm audit technical failure.' >&2; exit 1 ;;
esac
[[ -s "$report" ]] || { echo '[FAIL] Missing pnpm audit report.' >&2; exit 1; }

# Slurp to reject concatenated JSON and require an actual, complete audit.
# Counts describe occurrences; advisory keys describe distinct advisories.
jq -e -s --argjson status "$status" '
  def count: type == "number" and . >= 0 and floor == .;
  def lower: . == "info" or . == "low" or . == "moderate";
  if length == 1 then .[0] else error("Expected one audit report") end |
  if (type == "object" and (has("error") | not) and
      (.actions | type == "array") and
      (.advisories | type == "object") and
      (.metadata.totalDependencies | count and . > 0) and
      (.metadata.vulnerabilities |
        type == "object" and
        (.info | count) and (.low | count) and (.moderate | count) and
        (.high | count) and (.critical | count)) and
      (.metadata.vulnerabilities | .high == 0 and .critical == 0) and
      (all(.advisories[]; type == "object" and (.severity | lower))) and
      ((.metadata.vulnerabilities | .info + .low + .moderate > 0) ==
       (.advisories | length > 0)) and
      ($status == 0 or (.metadata.vulnerabilities | .info + .low + .moderate > 0)))
  then .metadata.vulnerabilities
  else error("Invalid audit evidence, unexplained exit status, or HIGH/CRITICAL finding")
  end
' "$report"
