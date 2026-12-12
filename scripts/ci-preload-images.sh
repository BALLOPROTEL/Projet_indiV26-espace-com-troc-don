#!/usr/bin/env bash
# Common Docker preparation for isolated CI integration and browser jobs.
# Same official library images and registry fallbacks as the previous jobs.
set -euo pipefail

pull_official() {
  local image="$1" source attempt
  if docker image inspect "${image}" >/dev/null 2>&1; then
    echo "[CI] Local official image available: ${image}"
    return 0
  fi
  for source in "public.ecr.aws/docker/library/${image}" "mirror.gcr.io/library/${image}" "docker.io/library/${image}"; do
    for attempt in 1 2; do
      echo "[CI] Pull ${image} from ${source} (try ${attempt}/2)"
      if docker pull "${source}"; then
        docker tag "${source}" "${image}"
        return 0
      fi
      if [[ "${attempt}" -lt 2 ]]; then sleep "$((attempt * 3))"; fi
    done
  done
  echo "[FAIL] Official registries unavailable for ${image}" >&2
  return 1
}

for image in postgres:16-alpine rabbitmq:4.1-management-alpine node:24.20.0-alpine3.24 alpine:3.24.1; do
  pull_official "${image}"
  docker image inspect "${image}" >/dev/null
done
