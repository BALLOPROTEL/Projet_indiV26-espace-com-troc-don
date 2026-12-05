# Verify the published lab image without relying on human-readable inspect output.
verify_registry_image() {
  local target="$1" id="$2" platform="$3" evidence="$4"
  local digest actual child remote
  mkdir -p "$evidence" || return 1
  echo "[GHCR] Push $target ($platform)" >&2
  if ! docker push "$target" > "$evidence/push.log" 2>&1; then
    cat "$evidence/push.log" >&2
    echo "[FAIL] GHCR push failed: $target" >&2
    return 1
  fi
  cat "$evidence/push.log" >&2
  digest="$(sed -nE 's/^.*digest:[[:space:]]+(sha256:[0-9a-f]{64})[[:space:]]+size:[[:space:]]+[0-9]+[[:space:]]*$/\1/p' "$evidence/push.log" | sort -u)"
  if [[ ! "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]; then
    echo "[FAIL] Missing or ambiguous push digest: $target" >&2
    return 1
  fi
  echo "[GHCR] Verify remote tag $target at $digest" >&2
  docker buildx imagetools inspect --format '{{json .Manifest}}' "$target" > "$evidence/tag.json" || return 1
  actual="$(jq -er '.digest | select(type == "string" and test("^sha256:[0-9a-f]{64}$"))' "$evidence/tag.json")" || return 1
  if [[ "$actual" != "$digest" ]]; then
    echo "[FAIL] Tag digest differs from push digest: $target" >&2
    return 1
  fi
  remote="${target%:*}@$digest"
  docker buildx imagetools inspect --raw "$remote" > "$evidence/manifest.json" || return 1
  # BuildKit may publish an OCI index containing a runnable manifest and attestations.
  # Accept exactly one runnable descriptor for the local platform; no unscanned variants.
  if jq -e 'has("manifests")' "$evidence/manifest.json" >/dev/null; then
    child="$(jq -er --arg platform "$platform" '
      select(.schemaVersion == 2 and (.manifests | type == "array")) |
      [.manifests[] | select((.platform.os + "/" + .platform.architecture) == $platform)] as $r |
      select(($r | length) == 1) |
      $r[0].digest as $d |
      select($d | type == "string" and test("^sha256:[0-9a-f]{64}$")) |
      select(all(.manifests[]; .digest == $d and . == $r[0] or
        (.platform.os == "unknown" and .platform.architecture == "unknown" and
         .annotations["vnd.docker.reference.type"] == "attestation-manifest" and
         .annotations["vnd.docker.reference.digest"] == $d and
         (.digest | type == "string" and test("^sha256:[0-9a-f]{64}$"))))) | $d
    ' "$evidence/manifest.json")" || {
      echo "[FAIL] Unexpected image index (extra or missing platform): $target" >&2
      return 1
    }
    docker buildx imagetools inspect --raw "${target%:*}@$child" > "$evidence/image-manifest.json" || return 1
  else
    cp -- "$evidence/manifest.json" "$evidence/image-manifest.json" || return 1
  fi
  if ! jq -e --arg id "$id" '.schemaVersion == 2 and .config.digest == $id and (has("manifests") | not)' "$evidence/image-manifest.json" >/dev/null; then
    echo "[FAIL] Registry image config differs from scanned Docker ID: $target" >&2
    return 1
  fi
  printf '%s\n' "$digest"
}
