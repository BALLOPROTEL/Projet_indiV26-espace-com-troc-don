# SEC-06 — Dynamic application security testing

Refs #185. First increment: anonymous passive baseline, independent of SEC-03.
A disposable GitHub-hosted runner starts a uniquely named Compose stack.
The scanner attaches only to an internal Docker network containing the web
container. The target is fixed to http://sec06-web:3001; no production URL
or arbitrary target input. No active scan, external credentials, or deployment.
The official ZAP stable image is resolved to a digest per run; record it.
Raw scan reports and logs remain temporary, only rule IDs, severity, counts
and scanner digest are uploaded. Missing/malformed results, unexpected targets,
scanner execution errors and high alerts block the gate. Medium/low findings
are retained for triage; WARN is not automatically equivalent to high.

## Next increments
- Validate real first scan and coverage, review HTTP-only limitations.
- Add explicit public API route coverage, then authenticated synthetic test
  accounts and scoped authorization checks in disposable infrastructure.
- Triage findings, document false positives with evidence, remediate.
- Verify full CI and configure mandatory gate before closure.
- Active DAST only after reviewing scope and isolation; production and third
  parties remain forbidden. Stripe and production deployment out of scope.

Reference: https://www.zaproxy.org/docs/docker/baseline-scan/
