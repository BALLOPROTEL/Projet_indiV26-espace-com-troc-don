#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATIC_ONLY=false
KUBECTL_SHIM_DIR=""
RENDERED=""

cleanup() {
  [ -z "${RENDERED}" ] || rm -f "${RENDERED}"
  [ -z "${KUBECTL_SHIM_DIR}" ] || rm -rf "${KUBECTL_SHIM_DIR}"
}
trap cleanup EXIT INT TERM

if [ "${1:-}" = "--static" ]; then
  STATIC_ONLY=true
fi

cd "${ROOT_DIR}"

echo "=== LOT 9B-B - object storage validation ==="

for file in   infra/minio/Dockerfile.server   infra/minio/Dockerfile.mc-bootstrap   infra/minio/listing-images-policy.json   infra/k8s/minikube/minio-pvc.yaml   infra/k8s/minikube/minio-deployment.yaml   infra/k8s/minikube/minio-service.yaml   infra/k8s/minikube/minio-bootstrap-configmap.yaml   infra/k8s/minikube/minio-bootstrap-job.yaml   apps/catalog-service/src/storage/object-storage.service.ts   apps/catalog-service/src/storage/storage.module.ts   apps/catalog-service/src/listings/image-file.validator.ts   apps/catalog-service/src/listings/listing-images.service.ts   apps/catalog-service/src/listings/listing-images.controller.ts   apps/catalog-service/test/object-storage.integration-spec.ts   scripts/ci-test-catalog-storage.sh scripts/catalog-storage-local.sh scripts/catalog-storage-local-target.mjs; do
  test -f "${file}" || {
    echo "[FAIL] Missing LOT 9B-B artifact: ${file}"
    exit 1
  }
done

python3 - <<'PY'
import json
from pathlib import Path

policy = json.loads(
    Path("infra/minio/listing-images-policy.json").read_text(
        encoding="utf-8"
    )
)
serialized = json.dumps(policy)
required = [
    "s3:GetBucketLocation",
    "s3:ListBucket",
    "s3:GetObject",
    "s3:PutObject",
    "s3:DeleteObject",
    "arn:aws:s3:::listing-images",
]
for item in required:
    assert item in serialized, item

assert "s3:*" not in serialized
print("[OK] Bucket policy JSON is valid and least-privilege.")
PY

# SEC-03 now builds from pinned upstream source instead of downloading release
# executables. Verify the replacement provenance contract, not obsolete binary
# digests. Both source identity and the exact reviewed dependency graph must hold.
python3 - <<'PY'
import hashlib
from pathlib import Path

for recipe, name, source, mod_hash, sum_hash in [
    ("Dockerfile.server", "server", "9e49d5e7a648f00e26f2246f4dc28e6b07f8c84a",
     "e97281a120c237b8be90af4de8bfab5e624afb6bf97b6d2bce39bc3e1e4b0e0a",
     "e6abc0cd6749767bd149f7bc31560c9046dde2b42642c63f30aaa6a6839de5ec"),
    ("Dockerfile.mc-bootstrap", "mc", "7394ce0dd2a80935aded936b09fa12cbb3cb8096",
     "7ae86292f4be707a15eaf8ac6ed8ee260a2ac07583a918f9bc3e3b19d7542d57",
     "ad05378c0080c0233b7b4ba865d41ecfb38307d9c827cf97f7e7e6b74ed7d2cc"),
]:
    base = Path("infra/minio")
    dockerfile = (base / recipe).read_text(encoding="utf-8")
    required = [
        f"ARG SOURCE_COMMIT={source}",
        'git fetch --depth 1 origin "${SOURCE_COMMIT}"',
        'test "$(git rev-parse HEAD)" = "${SOURCE_COMMIT}"',
        f"COPY infra/minio/locks/{name}/go.mod infra/minio/locks/{name}/go.sum ./",
        f"'{mod_hash}' go.mod", f"'{sum_hash}' go.sum",
        "sha256sum -c /tmp/minio-lock.sha256",
        "GOTOOLCHAIN=local GOSUMDB=sum.golang.org",
        "go mod verify", "go build -mod=readonly", "go version -m",
    ]
    for item in required:
        assert item in dockerfile, (recipe, item)
    assert dockerfile.count("sha256sum -c /tmp/minio-lock.sha256") == 2, recipe
    for filename, expected in [("go.mod", mod_hash), ("go.sum", sum_hash)]:
        path = base / "locks" / name / filename
        assert path.is_file() and not path.is_symlink(), path
        assert hashlib.sha256(path.read_bytes()).hexdigest() == expected, path

print("[OK] MinIO/MC pinned source and exact Go dependency integrity contract.")
PY

grep -q 'type: Recreate' infra/k8s/minikube/minio-deployment.yaml
grep -q 'dockerfile: infra/minio/Dockerfile.mc-bootstrap' compose.yaml
grep -q 'image: projet-indiv26-minio-bootstrap:lot9b-local' compose.yaml
grep -q 'image: projet-indiv26-minio-bootstrap:lot9b-local' infra/k8s/minikube/minio-bootstrap-job.yaml
grep -q 'imagePullPolicy: Never' infra/k8s/minikube/minio-bootstrap-job.yaml

if grep -R -qE 'image:[[:space:]]+(quay\.io/)?minio/mc:' compose.yaml infra/k8s/minikube; then
  echo "[FAIL] External minio/mc container image reference detected."
  exit 1
fi

if grep -qE '"\$MINIO_ROOT_USER"|"\$MINIO_ROOT_PASSWORD"|"\$S3_ACCESS_KEY"|"\$S3_SECRET_KEY"' compose.yaml; then
  echo "[FAIL] Unescaped Compose bootstrap variable detected; defer variables to the container."
  exit 1
fi

if command -v docker >/dev/null 2>&1; then
  docker compose config >/dev/null
  echo "[OK] Docker Compose with MinIO renders successfully."
fi

if ! command -v kubectl >/dev/null 2>&1; then
  if command -v minikube >/dev/null 2>&1; then
    KUBECTL_SHIM_DIR="$(mktemp -d)"
    cat > "${KUBECTL_SHIM_DIR}/kubectl" <<'EOF'
#!/usr/bin/env bash
exec minikube kubectl -- "$@"
EOF
    chmod +x "${KUBECTL_SHIM_DIR}/kubectl"
    export PATH="${KUBECTL_SHIM_DIR}:${PATH}"
  else
    echo "[FAIL] kubectl or minikube is required for Kustomize validation."
    exit 1
  fi
fi

RENDERED="$(mktemp)"
kubectl kustomize infra/k8s/minikube > "${RENDERED}"

grep -q 'name: minio' "${RENDERED}"
grep -q 'name: minio-bootstrap' "${RENDERED}"
grep -q 'name: object-storage-credentials' "${RENDERED}"
grep -q 'S3_ENDPOINT: http://minio:9000' "${RENDERED}"
grep -q 'type: ClusterIP' infra/k8s/minikube/minio-service.yaml

if grep -R -q '^kind: Ingress$' infra/k8s/minikube/minio*.yaml; then
  echo "[FAIL] MinIO must not have a public Ingress."
  exit 1
fi

echo "[OK] MinIO Kubernetes resources render without public Ingress."
echo "[OK] LOT 9B-B static validation: PASS"

if [ "${STATIC_ONLY}" = true ]; then
  exit 0
fi

if [[ $# == 0 ]]; then
  exec bash scripts/catalog-storage-local.sh
fi

# Hosted CI bootstrap for the separate Catalog integration fixture.
[[ "$1" == --ci-bootstrap && $# == 1 && "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]] || {
  echo "[FAIL] Storage bootstrap is restricted to hosted CI." >&2
  exit 1
}

for cmd in docker curl; do
  command -v "${cmd}" >/dev/null 2>&1 || {
    echo "[FAIL] Missing command for live storage validation: ${cmd}"
    exit 1
  }
done

echo "[INFO] Building pinned MinIO bootstrap image..."
docker compose build --pull minio-init

echo "[INFO] Starting MinIO and bucket bootstrap..."
docker compose up -d minio minio-init

BOOTSTRAP_OK=false
for attempt in $(seq 1 60); do
  minio_init_id="$(docker compose ps -aq minio-init | head -n 1)"
  state="$(docker inspect -f '{{.State.Status}}' "${minio_init_id}" 2>/dev/null || true)"
  exit_code="$(docker inspect -f '{{.State.ExitCode}}' "${minio_init_id}" 2>/dev/null || true)"

  if [ "${state}" = "exited" ]; then
    if [ "${exit_code}" = "0" ]; then
      BOOTSTRAP_OK=true
      break
    fi

    echo "[FAIL] MinIO bootstrap exited with code ${exit_code}."
    docker compose logs minio-init || true
    exit 1
  fi

  echo "[WAIT] MinIO bootstrap: ${attempt}/60"
  sleep 2
done

if [ "${BOOTSTRAP_OK}" != "true" ]; then
  echo "[FAIL] MinIO bootstrap did not complete in time."
  docker compose logs minio-init || true
  exit 1
fi

HEALTH_STATUS="$(curl -sS -o /dev/null -w '%{http_code}'   http://127.0.0.1:9000/minio/health/live)"

if [ "${HEALTH_STATUS}" != "200" ]; then
  echo "[FAIL] MinIO health returned HTTP ${HEALTH_STATUS}; expected 200."
  exit 1
fi

ANON_STATUS="$(curl -sS -o /dev/null -w '%{http_code}'   http://127.0.0.1:9000/listing-images/)"

if [ "${ANON_STATUS}" != "403" ]; then
  echo "[FAIL] Anonymous bucket access returned HTTP ${ANON_STATUS}; expected 403."
  exit 1
fi

echo "[OK] MinIO healthy and listing-images bucket rejects anonymous access."

echo "Hosted CI MinIO bootstrap: PASS"
