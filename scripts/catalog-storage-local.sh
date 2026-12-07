#!/usr/bin/env bash
# The normal project, database and volumes are never used by this fixture.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
for cmd in docker node pnpm curl; do
  command -v "$cmd" >/dev/null
done
export CATALOG_STORAGE_FIXTURE_PROJECT="simp03-storage-$(node -e 'process.stdout.write(require("node:crypto").randomBytes(12).toString("hex"))')"
export POSTGRES_HOST_PORT=55443 MINIO_API_HOST_PORT=19100 MINIO_CONSOLE_HOST_PORT=19101
export CATALOG_STORAGE_FIXTURE_MODE=local
export CATALOG_DATABASE_URL='postgresql://app:app_local_change_me@127.0.0.1:55443/simp03_storage_local?schema=catalog'
export S3_ENDPOINT=http://127.0.0.1:19100 S3_REGION=us-east-1 S3_BUCKET=listing-images S3_FORCE_PATH_STYLE=true
# These are the disposable Compose bootstrap credentials, not user credentials.
export S3_ACCESS_KEY=marketplace-api S3_SECRET_KEY=marketplace_storage_local_change_me_2026
project="$CATALOG_STORAGE_FIXTURE_PROJECT"
compose() {
  docker compose --env-file /dev/null --project-name "$project" --file compose.yaml "$@"
}
# Fail before creating any resources if the resolved model is not isolated.
compose config --format json | node scripts/catalog-storage-local-target.mjs --model
[[ -z "$(docker ps -aq --filter "label=com.docker.compose.project=$project")" ]]
[[ -z "$(docker volume ls -q --filter "label=com.docker.compose.project=$project")" ]]
[[ -z "$(docker network ls -q --filter "label=com.docker.compose.project=$project")" ]]
for volume in projet_indiv26_pgdata projet_indiv26_minio_data projet_indiv26_rabbitmq_data; do
  if docker volume inspect "$project"_"$volume" >/dev/null 2>&1; then
    echo '[FAIL] Fixture volume already exists' >&2
    exit 1
  fi
done
if docker network inspect "${project}_default" >/dev/null 2>&1; then
  echo '[FAIL] Fixture network already exists' >&2
  exit 1
fi
cleanup() {
  compose down -v --remove-orphans
}
trap cleanup EXIT
compose build minio minio-init
compose up -d --wait --wait-timeout 120 postgres minio
compose run --rm --no-deps minio-init
export CATALOG_STORAGE_FIXTURE_POSTGRES="$(docker inspect --format '{{.Id}}' "$(compose ps -q postgres)")"
export CATALOG_STORAGE_FIXTURE_MINIO="$(docker inspect --format '{{.Id}}' "$(compose ps -q minio)")"
node scripts/catalog-storage-local-target.mjs
[[ "$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$S3_ENDPOINT/minio/health/live")" == 200 ]]
[[ "$(curl -sS --max-time 10 -o /dev/null -w '%{http_code}' "$S3_ENDPOINT/listing-images/")" == 403 ]]
docker exec "$CATALOG_STORAGE_FIXTURE_POSTGRES" createdb -U app simp03_storage_local
pnpm catalog:migrate:deploy
pnpm --filter catalog-service prisma:generate
pnpm --filter catalog-service exec jest --config jest.config.cjs --testRegex '/test/.*\.integration-spec\.ts$' --runInBand --runTestsByPath test/object-storage.integration-spec.ts
cleanup
trap - EXIT
echo '[PASS] Isolated local Catalog PostgreSQL/MinIO storage validation'
