# Verify the published lab image without relying on human-readable inspect output.
verify_raw_digest() {
  local expected="$1" file="$2" actual
  actual="sha256:$(sha256sum "$file" | cut -d ' ' -f1)" || return 1
  if [[ "$actual" != "$expected" ]]; then
    echo "[FAIL] Raw manifest digest mismatch: $file" >&2
    return 1
  fi
}
# Bound retries to the observed GHCR denial; never retry a verification failure.
push_registry_image() {
  local target="$1" id="$2" evidence="$3"
  local attempt log delay
  rm -f -- "$evidence/push.log" "$evidence"/push-attempt-{1,2,3}.log || return 1
  for attempt in 1 2 3; do
    if ! check_identity "$target" "$id"; then
      echo "[FAIL] Local image identity changed before push: $target" >&2
      return 1
    fi
    log="$evidence/push-attempt-$attempt.log"
    echo "[GHCR] Push attempt $attempt/3: $target" >&2
    if docker push "$target" > "$log" 2>&1; then
      cat "$log" >&2
      cp -- "$log" "$evidence/push.log" || return 1
      return 0
    fi
    cat "$log" >&2
    cp -- "$log" "$evidence/push.log" || return 1
    if [[ "$attempt" == 3 ]] || ! grep -Eq '^error from registry: denied[[:space:]]*$|^denied[[:space:]]*$' "$log"; then
      echo "[FAIL] GHCR push failed: $target (attempt $attempt)" >&2
      return 1
    fi
    # Observed first-publish denials can clear without a permission change.
    # This is not a permission bypass: the same tag, ID and credential are used.
    delay=10
    if [[ "$attempt" == 2 ]]; then delay=30; fi
    echo "[GHCR] Registry denied; retrying same image after ${delay}s: $target" >&2
    sleep "$delay" || return 1
  done
  return 1
}
verify_registry_image() {
  local target="$1" id="$2" platform="$3" evidence="$4" report="$5"
  local digest actual child remote identity
  mkdir -p "$evidence" || return 1
  echo "[GHCR] Push $target ($platform)" >&2
  rm -f -- "$evidence"/{tag.json,manifest.json,image-manifest.json,identity.txt} || return 1
  push_registry_image "$target" "$id" "$evidence" || return 1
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
  verify_raw_digest "$digest" "$evidence/manifest.json" || return 1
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
    verify_raw_digest "$child" "$evidence/image-manifest.json" || return 1
  else
    cp -- "$evidence/manifest.json" "$evidence/image-manifest.json" || return 1
  fi
  # The classic store uses a config ID; the containerd store may use the root
  # manifest/index ID. In that case bind the exact raw root and child digests
  # to the scanner's platform and ordered compressed-layer digests.
  identity="$(jq -er --arg id "$id" --arg root "$digest" --arg platform "$platform" --slurpfile report "$report" '
    select(.schemaVersion == 2 and (has("manifests") | not) and (.config.digest | type == "string" and test("^sha256:[0-9a-f]{64}$"))) |
    if $id == $root then
      ($report[0].Metadata) as $m |
      select($m.ImageID == $id and ($m.ImageConfig.os + "/" + $m.ImageConfig.architecture) == $platform) |
      select((.layers | type == "array" and length > 0) and all(.layers[]; .digest | type == "string" and test("^sha256:[0-9a-f]{64}$"))) |
      select(($m.Layers | type == "array" and length > 0) and ([.layers[].digest] == [$m.Layers[].Digest])) |
      "manifest-identity"
    else
      select(.config.digest == $id) | "config-identity"
    end
  ' "$evidence/image-manifest.json")" || {
    echo "[FAIL] Registry manifest identity/platform/layers differ from scanned image: $target" >&2
    return 1
  }
  printf '%s\n' "$identity" > "$evidence/identity.txt" || return 1
  echo "[GHCR] Verified $identity for $target" >&2
  printf '%s\n' "$digest"
}
