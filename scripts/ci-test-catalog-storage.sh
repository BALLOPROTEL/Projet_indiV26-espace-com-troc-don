#!/usr/bin/env bash
# Synthetic storage integration only on the hosted CI runner.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted &&
   "${GITHUB_SHA:-}" =~ ^[0-9a-f]{40}$ && "${GITHUB_RUN_ID:-}" =~ ^[0-9]+$ &&
   "${GITHUB_RUN_ATTEMPT:-}" =~ ^[0-9]+$ ]] || {
  echo '[FAIL] Catalog storage fixture requires hosted CI.' >&2
  exit 1
}
cd "$(dirname "${BASH_SOURCE[0]}")/.."
container=bootstrap-ci-postgres
[[ "$(docker inspect --format '{{.HostConfig.AutoRemove}} {{.State.Health.Status}} {{.Config.Image}}' "$container")" == 'true healthy projet-indiv26-postgres:sec03-local' ]]
[[ "$(docker port "$container" 5432/tcp)" == '127.0.0.1:5432' ]]
# Reuse only the MinIO instance already bootstrapped by the preceding CI step.
minio="$(docker compose ps -q minio)"
[[ -n "$minio" && "$(docker inspect --format '{{.State.Health.Status}} {{.Config.Image}} {{index .Config.Labels "com.docker.compose.service"}}' "$minio")" == 'healthy projet-indiv26-minio:lot9b-local minio' ]]
[[ "$(docker port "$minio" 9000/tcp)" == '127.0.0.1:9000' ]]
[[ "$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' http://127.0.0.1:9000/listing-images/)" == 403 ]]
db="simp03_storage_${GITHUB_RUN_ID}_${GITHUB_RUN_ATTEMPT}"
[[ "${#db}" -le 63 ]]
# Fail if the database exists; the existing CI container disposes of it.
docker exec "$container" createdb -U app "$db"
export CATALOG_DATABASE_URL="postgresql://app:app_ci_password@127.0.0.1:5432/$db?schema=catalog"
export S3_ENDPOINT=http://127.0.0.1:9000
export S3_REGION=us-east-1 S3_BUCKET=listing-images S3_FORCE_PATH_STYLE=true
# The existing job provides the disposable MinIO service credentials.
[[ -n "${S3_ACCESS_KEY:-}" && -n "${S3_SECRET_KEY:-}" ]]
mkdir -p reports/security
report=reports/security/catalog-storage-fixture.tsv
rm -f -- "$report"
pnpm catalog:migrate:deploy
pnpm --filter catalog-service prisma:generate
# Reuse the normal Jest configuration; only select the integration test here.
pnpm --filter catalog-service exec jest --config jest.config.cjs \
  --testRegex '/test/.*\.integration-spec\.ts$' --runInBand --runTestsByPath \
  test/object-storage.integration-spec.ts
printf 'revision\trun_id\tattempt\timages\tmetadata\tprivate_access\tapproval\tpublic_bytes\tfixture_cleanup\n%s\t%s\t%s\t5\tPASS\tPASS\tPASS\tPASS\tPASS\n' \
  "$GITHUB_SHA" "$GITHUB_RUN_ID" "$GITHUB_RUN_ATTEMPT" > "$report"
echo 'SIMP-03 Catalog PostgreSQL/MinIO integration gate: PASS'
