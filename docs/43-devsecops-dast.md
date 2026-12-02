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

## Increment 4 — Authenticated passive requestor
A separate fixed-scope ZAP Automation Framework plan requests GET /api/cart and /api/listings/me as a synthetic USER (200), and GET /api/admin/catalog/summary (403). Authentication is injected with ZAP's header environment variables and scoped to the isolated application host; no credentials in the plan or artifacts. The requestor fails on status mismatch, then waits for passive analysis and exports a sanitized report. No spider or active scan in the authenticated plan. The first CI must validate execution. Existing anonymous scans and separate nine-case RBAC suite remain.

CSP triage: 10055-4 (wildcard/missing resource constraints), 10055-5 (inline script), 10055-6 (inline style) each occurred three times per baseline #5. Form-action and X-Powered-By improvements are validated; remaining CSP work needs explicit resource inventory and a Next.js-compatible nonce/hash strategy for hydration and inline styles, with full browser regression. Do not mask these alerts or claim CSP complete.

## Increment 5 — resource allowlist
ZAP #7 validates all three fixed USER requests and returns no alerts for those responses; Web/API seeds still each report 9 MEDIUM (10055-4/5/6), 0 HIGH. Add explicit default-src and resource directives with exact configured Keycloak/API origins (HTTP(S), no credentials); preserve same-origin images and existing blob/data image previews. Next.js production script and style inline remain explicitly allowed until compatible nonces/hashes are validated. No production unsafe-eval. Verify effective CSP via the isolated runtime, full browser regression and ZAP. This is partial CSP remediation, not closure or a guarantee of zero alerts. Next.js request-specific nonces impose dynamic rendering and caching tradeoffs; assess separately rather than force all routes dynamic without performance validation.

## Bilan de validation et risques résiduels — 2 décembre 2026

Référence : [ZAP #8](https://github.com/BALLOPROTEL/Projet_indiV26-espace-com-troc-don/actions/runs/46845484026), commit 214c59f, 9 workflows verts dont recette navigateur #258 et Bootstrap #914. Neuf tests RBAC passent. Les trois requêtes GET USER authentifiées (200, 200, 403) passent, rapport sans alerte. Les deux scans anonymes passent : chacun 0 HIGH, 9 MEDIUM (10055-5 x4 et 10055-6 x5), 0 LOW, 6 INFO (10019-1 x5, 10109 x1). Les deux rapports peuvent se chevaucher ; ne pas additionner. 10055-4 (sources trop permissives) n'est plus détectée. X-Powered-By retiré, form-action et default-src self, origines explicites, aucune directive unsafe-eval en production. 

| Risque résiduel | Traitement et décision proposée | Suivi |
|---|---|---|
| 10055-5 / scripts inline | CSP limite les origines mais unsafe-inline reste permis pour l'hydratation Next.js. Ne constitue pas un faux positif. Étudier nonce/hash, compatibilité SSO et impact rendu/cache ; restriction actuelle acceptable uniquement pour la recette isolée sous réserve de revue. | Avant production, et à chaque évolution Next.js/CSP |
| 10055-6 / styles inline | Styles React/preview ; inventaire et suppression progressive des styles inline lorsque possible. Risque non déclaré corrigé. | Avant production |
| 10019-1 / type de contenu et 10109 / information | Constats informatifs à vérifier selon les réponses et le périmètre ; aucun classement en faux positif sans preuve. | Prochaine revue sécurité |

Périmètre réalisé : scans passifs Web/API et trois GET USER, RBAC indépendant. Ni scan actif, ni couverture exhaustive des routes/roles, ni certification HTTPS de production. Aucun risque accepté implicitement ; aucune dérogation au gate HIGH, aucune exclusion. Recommandation : intégrer le contrôle DAST après validation du SHA synchronisé et revue des risques MEDIUM pour environnement de test uniquement ; garder le suivi de la CSP et bloquer la publication production non validée. Les rapports restent visibles. Le lot CI-OPT-01 #199 doit préserver ces preuves et le contrôle dynamique.
