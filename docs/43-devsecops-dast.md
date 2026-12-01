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

## Increment 2
- Disable Next.js X-Powered-By (ZAP 10037). CSP 10055 is retained for triage; do not blindly weaken or enforce a policy that breaks hydration/login.
- Fixed loopback HTTP assertions for public listings/products, anonymous protected routes, synthetic USER and ADMIN access. Read-only GETs, no token/body in artifacts, no configurable host. Separate anonymous passive ZAP baseline seeded at `/api/listings`.
- Authenticated checks are deterministic HTTP/RBAC checks, not yet authenticated ZAP spidering. HTTPS, full authorization coverage and CSP refinement remain outstanding.

## Increment 3 — CSP triage
Add the same-origin form-action directive to the existing policy (Keycloak login is initiated via its JavaScript redirect). Browser regression tests must pass. Preserve sanitized ZAP alertRef sub-rule identifiers and distinguish Web/API seed reports; no raw payload, URL or token is exported. Remaining CSP findings require targeted triage; no claim of complete CSP coverage.
