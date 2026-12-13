#!/usr/bin/env bash
# Evidence only: no build, no runtime dependency change, no repository write.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${GITHUB_SHA:-}" =~ ^[0-9a-f]{40}$ ]]
case "${MATRIX_NAME:-}" in
  minio) source=server; modules=(github.com/klauspost/compress@v1.20.2 github.com/go-openapi/swag/yamlutils@v0.27.1);;
  minio-init) source=mc; modules=(github.com/klauspost/compress@v1.20.2);;
  *) exit 1;;
esac
out=reports/container-security/candidate-locks
mkdir -p "$out"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cp "infra/minio/locks/$source/"{go.mod,go.sum} "$work/"
# Official Go proxy + public checksum database; resolve only exact candidates.
# The resulting graph is unapproved evidence, never consumed by this build.
docker run --rm --user "$(id -u):$(id -g)" \
  -e HOME=/tmp -e GOPATH=/tmp/gopath -e GOCACHE=/tmp/gocache \
  -e GOTOOLCHAIN=local -e GOSUMDB=sum.golang.org -e GOPROXY=https://proxy.golang.org \
  -v "$work:/work" -w /work golang:1.27.4-alpine3.24 \
  sh -ec 'go get "$@"; go mod download; go mod verify; go list -m all > graph.txt' sh "${modules[@]}"
cp "$work/"{go.mod,go.sum,graph.txt} "$out/"
printf '%s\n' "$GITHUB_SHA" > "$out/revision.txt"
printf '%s\n' "${modules[@]}" > "$out/requested.txt"
(cd "$out" && sha256sum go.mod go.sum graph.txt > manifest.sha256)
status=0
diff -u "infra/minio/locks/$source/go.mod" "$out/go.mod" > "$out/go.mod.diff" || status=$?
[[ "$status" -le 1 ]]
cat "$out/manifest.sha256" "$out/go.mod.diff"
