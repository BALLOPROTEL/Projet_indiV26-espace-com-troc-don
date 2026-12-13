#!/usr/bin/env bash
# Synthetic legacy copy only; never use an existing database or user backup.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted &&
   "${GITHUB_SHA:-}" =~ ^[0-9a-f]{40}$ && "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ &&
   "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]+$ ]] || {
  echo '[FAIL] Historical fixture requires hosted CI.' >&2
  exit 1
}
cd "$(dirname "${BASH_SOURCE[0]}")/.."
container=bootstrap-ci-postgres
[[ "$(docker inspect --format '{{.HostConfig.AutoRemove}} {{.State.Health.Status}} {{.Config.Image}}' "$container")" == 'true healthy projet-indiv26-postgres:sec03-local' ]]
[[ "$(docker port "$container" 5432/tcp)" == '127.0.0.1:5432' ]]
db="simp03_fixture_${GITHUB_RUN_ID}_${GITHUB_RUN_ATTEMPT}"
[[ "${#db}" -le 63 ]]
# Fail if the DB exists. It is disposed of with the existing isolated CI container.
# No DROP DATABASE, schema reset, or use of any externally supplied DB URL.
docker exec "$container" createdb -U app "$db"
psql_fixture() {
  docker exec -i "$container" psql -X -U app -d "$db" -v ON_ERROR_STOP=1 "$@"
}
psql_fixture < tests/db/legacy-copy-fixture.sql
source_hash() {
  psql_fixture -At <<'SQL' | sha256sum | cut -d ' ' -f1
BEGIN READ ONLY;
SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public."Listing" t;
SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public."ListingImage" t;
SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public."ListingTradeWish" t;
SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public."Proposal" t;
SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM public."MarketplaceTransaction" t;
ROLLBACK;
SQL
}
before="$(source_hash)"
[[ "$before" =~ ^[0-9a-f]{64}$ ]]
# Use the actual service migration entrypoints, overriding only the fixture URLs.
export CATALOG_DATABASE_URL="postgresql://app:app_ci_password@127.0.0.1:5432/$db?schema=catalog"
export MARKETPLACE_DATABASE_URL="postgresql://app:app_ci_password@127.0.0.1:5432/$db?schema=marketplace"
mkdir -p reports/security
report=reports/security/legacy-copy-fixture.tsv
rm -f -- "$report"
for pass in initial replay; do
  pnpm catalog:migrate:deploy
  pnpm marketplace-service:migrate:deploy
  psql_fixture < tests/db/legacy-copy-assert.sql
  [[ "$(source_hash)" == "$before" ]]
  echo "SIMP-03 $pass migration and unchanged source: PASS"
done
printf 'revision\trun_id\tattempt\tlegacy_tables\tfixture_rows\tinitial\treplay\tsource_unchanged\n%s\t%s\t%s\t5\t32\tPASS\tPASS\tPASS\n' \
  "$GITHUB_SHA" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" > "$report"
# Replay the two immutable historical correction scripts only on synthetic data.
# All six cases run inside a single transaction that ends in ROLLBACK.
correction_report=reports/security/legacy-corrections-fixture.tsv
rm -f -- "$correction_report"
cat tests/db/legacy-corrections/seed.sql \
    tests/db/legacy-corrections/20260928_093000.sql \
    tests/db/legacy-corrections/assert-initial.sql \
    tests/db/legacy-corrections/20260928_104500.sql \
    tests/db/legacy-corrections/assert-corrective.sql | psql_fixture
[[ "$(source_hash)" == "$before" ]]
psql_fixture < tests/db/legacy-copy-assert.sql
printf 'revision\trun_id\tattempt\tscenarios\tinitial\tcorrective\trollback_source_unchanged\n%s\t%s\t%s\t6\tPASS\tPASS\tPASS\n' \
  "$GITHUB_SHA" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" > "$correction_report"
echo 'SIMP-03 historical correction fixture gate: PASS'
echo 'SIMP-03 historical fixture migration gate: PASS'
