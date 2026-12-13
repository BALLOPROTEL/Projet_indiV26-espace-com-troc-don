#!/usr/bin/env python3
"""Prepare a disposable hosted CI checkout for the candidate Kind test."""
import os
from pathlib import Path
assert os.environ.get("GITHUB_ACTIONS") == "true"
assert os.environ.get("RUNNER_ENVIRONMENT") == "github-hosted"
assert os.environ.get("FINAL_STORAGE_KIND_PROBE") == "true"

def replace(path, old, new):
    p = Path(path)
    text = p.read_text()
    assert text.count(old) == 1, (path, old)
    p.write_text(text.replace(old, new))

guard = r'''
[[ "$GITHUB_ACTIONS" == true && "$RUNNER_ENVIRONMENT" == github-hosted && "$FINAL_STORAGE_KIND_PROBE" == true ]] || exit 1
'''
for script in ["m7-build-images","m7-k8s-runtime-config","m7-k8s-apply","m7-kind-smoke"]:
    replace(f"scripts/{script}.sh", "set -euo pipefail\n", "set -euo pipefail\n"+guard)

replace("infra/seaweedfs/s3-only-proxy.go", '"minio:9000"', '"127.0.0.1:8333"')
p = Path("infra/seaweedfs/Dockerfile.s3-proxy")
Path("infra/seaweedfs/Dockerfile.s3-proxy.kind").write_text(p.read_text().replace("COPY s3-only-proxy.go .", "COPY infra/seaweedfs/s3-only-proxy.go ."))
replace("scripts/m7-build-images.sh", "build_image projet-indiv26-minio:lot9b-local -f infra/minio/Dockerfile.server", r'''docker pull docker.io/chrislusf/seaweedfs@sha256:ac75168c58bd25cb9a01ae7e41647373c53a20894ed5696f3aa2d17f12a29e6f
docker tag docker.io/chrislusf/seaweedfs@sha256:ac75168c58bd25cb9a01ae7e41647373c53a20894ed5696f3aa2d17f12a29e6f final-probe:seaweedfs-kind
build_image final-probe:s3-only-proxy-kind --network=none -f infra/seaweedfs/Dockerfile.s3-proxy.kind''')
replace("scripts/m7-build-images.sh",'echo "M7 Kubernetes images: PASS"',r'''mkdir -p reports/probe
for image in final-probe:seaweedfs-kind final-probe:s3-only-proxy-kind projet-indiv26-minio-bootstrap:lot9b-local; do
  report="reports/probe/$(printf '%s' "$image" | tr ':/' '__').json"
  id="$(docker image inspect --format '{{.Id}}' "$image")"
  trivy image --image-src docker --scanners vuln --severity HIGH,CRITICAL --ignore-unfixed=false --ignorefile /dev/null --list-all-pkgs --exit-code 1 --format json --output "$report" "$image"
  jq -e --arg id "$id" '.ArtifactType=="container_image" and .Metadata.ImageID==$id and any(.Results[]?; .Type=="gobinary" and (.Packages|length>0))' "$report" >/dev/null
done
echo "M7 Kubernetes images: PASS"''')
replace("scripts/m7-image-inventory.sh","  projet-indiv26-minio:lot9b-local","  final-probe:seaweedfs-kind\n  final-probe:s3-only-proxy-kind")
anchor='if kubectl -n "$'+'{NAMESPACE}" get secret keycloak-admin'
replace("scripts/m7-k8s-runtime-config.sh",anchor,r'''iam_dir="$(mktemp -d)"
chmod 0700 "$iam_dir"
jq -n --arg admin "$MINIO_ROOT_USER" --arg secret "$MINIO_ROOT_PASSWORD" --arg ak "$S3_ACCESS_KEY" --arg sk "$S3_SECRET_KEY" \
 '{identities:[{name:"probe-admin",credentials:[{accessKey:$admin,secretKey:$secret}],actions:["Admin","Read","Write","List","Tagging"]},{name:"probe-app",credentials:[{accessKey:$ak,secretKey:$sk}],actions:["Read:listing-images","Write:listing-images","List:listing-images"]}]}' > "$iam_dir/iam.json"
chmod 0600 "$iam_dir/iam.json"
kubectl -n "$NAMESPACE" create secret generic seaweedfs-probe-iam --from-file=iam.json="$iam_dir/iam.json" --dry-run=client -o yaml | kubectl apply -f - >/dev/null
rm -f "$iam_dir/iam.json"
rmdir "$iam_dir"

'''+anchor)
k8s="infra/k8s/minikube/"
replace(k8s+"minio-pvc.yaml","name: minio-data","name: seaweedfs-kind-probe-data")
replace(k8s+"minio-service.yaml","    - name: console\n      port: 9001\n      targetPort: console\n","")
Path(k8s+"minio-deployment.yaml").write_text(r'''apiVersion: apps/v1
kind: Deployment
metadata:
  name: minio
  namespace: projet-indiv26
  labels:
    app.kubernetes.io/name: minio
    app.kubernetes.io/part-of: projet-indiv26
spec:
  replicas: 1
  strategy:
    type: Recreate
  selector:
    matchLabels:
      app.kubernetes.io/name: minio
  template:
    metadata:
      labels:
        app.kubernetes.io/name: minio
        app.kubernetes.io/part-of: projet-indiv26
    spec:
      automountServiceAccountToken: false
      terminationGracePeriodSeconds: 60
      securityContext:
        runAsNonRoot: true
        runAsUser: 1000
        runAsGroup: 1000
        fsGroup: 1000
        seccompProfile:
          type: RuntimeDefault
      containers:
        - name: seaweedfs
          image: final-probe:seaweedfs-kind
          imagePullPolicy: Never
          args: ["server","-dir=/data","-ip=127.0.0.1","-ip.bind=127.0.0.1","-master.telemetry=false","-s3","-s3.port=8333","-s3.ip.bind=127.0.0.1","-s3.port.iceberg=0","-s3.port.lance=0","-s3.iam=false","-s3.config=/config/iam.json"]
          startupProbe:
            exec:
              command:
                - /bin/sh
                - -ec
                - 'curl -fsS --max-time 3 http://127.0.0.1:9333/dir/status >/dev/null && test "$(curl -sS --max-time 3 -o /dev/null -w "%{http_code}" http://127.0.0.1:8333/)" = 403'
            periodSeconds: 3
            timeoutSeconds: 5
            failureThreshold: 60
          readinessProbe:
            exec:
              command:
                - /bin/sh
                - -ec
                - 'test "$(curl -sS --max-time 3 -o /dev/null -w "%{http_code}" http://127.0.0.1:8333/)" = 403'
            periodSeconds: 5
            timeoutSeconds: 5
          livenessProbe:
            exec:
              command:
                - /bin/sh
                - -ec
                - 'curl -fsS --max-time 3 http://127.0.0.1:9333/dir/status >/dev/null'
            periodSeconds: 15
            timeoutSeconds: 5
            failureThreshold: 3
          resources:
            requests:
              cpu: 100m
              memory: 192Mi
            limits:
              cpu: 500m
              memory: 512Mi
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: [ALL]
          volumeMounts:
            - name: tmp
              mountPath: /tmp
            - name: data
              mountPath: /data
            - name: iam
              mountPath: /config
              readOnly: true
        - name: s3-proxy
          image: final-probe:s3-only-proxy-kind
          imagePullPolicy: Never
          ports:
            - name: s3
              containerPort: 9000
          startupProbe:
            exec:
              command: ["/s3-proxy","healthcheck"]
            periodSeconds: 3
            timeoutSeconds: 5
            failureThreshold: 60
          readinessProbe:
            exec:
              command: ["/s3-proxy","healthcheck"]
            periodSeconds: 5
            timeoutSeconds: 5
          livenessProbe:
            exec:
              command: ["/s3-proxy","healthcheck"]
            periodSeconds: 15
            timeoutSeconds: 5
            failureThreshold: 3
          resources:
            requests:
              cpu: 25m
              memory: 16Mi
            limits:
              cpu: 200m
              memory: 128Mi
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: [ALL]
      volumes:
        - name: tmp
          emptyDir: {}
        - name: data
          persistentVolumeClaim:
            claimName: seaweedfs-kind-probe-data
        - name: iam
          secret:
            secretName: seaweedfs-probe-iam
            defaultMode: 0440
''')
p=Path(k8s+"minio-bootstrap-job.yaml")
s=p.read_text()
start=s.index("              until mc alias")
end=s.index("          resources:",start)
p.write_text(s[:start]+r'''              ready=0
              for attempt in $(seq 1 60); do
                if mc alias set local http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null 2>&1 &&
                   mc mb --ignore-existing local/listing-images >/dev/null 2>&1 &&
                   mc stat local/listing-images >/dev/null 2>&1; then
                  ready=1
                  break
                fi
                sleep 2
              done
              test "$ready" = 1
              test "$(curl -sS --max-time 5 -o /dev/null -w '%{http_code}' http://minio:9000/listing-images/)" = 403
              echo "SeaweedFS listing-images bootstrap: PASS"
'''+s[end:])
replace("scripts/m7-kind-smoke.sh","kubectl -n projet-indiv26 get deployments,services,jobs,hpa\n",r'''storage_pod="$(kubectl -n projet-indiv26 get pods -l app.kubernetes.io/name=minio -o jsonpath='{.items[0].status.podIP}')"
[[ "$storage_pod" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]]
kubectl -n projet-indiv26 exec -i deployment/catalog-service -- env PROBE_STORAGE_IP="$storage_pod" node - <<'NODE'
const net=require('node:net');
const assert=require('node:assert/strict');
const connect=(host,port)=>new Promise(resolve=>{const s=net.createConnection({host,port});const done=v=>{s.destroy();resolve(v)};s.setTimeout(1500);s.once('connect',()=>done(true));s.once('error',()=>done(false));s.once('timeout',()=>done(false));});
(async()=>{assert.equal(await connect('minio',9000),true);assert.equal(await connect(process.env.PROBE_STORAGE_IP,9000),true);for(const port of [8333,9333,8080,8888,19333,18080,18888,18333,19000,8181,9101]) assert.equal(await connect(process.env.PROBE_STORAGE_IP,port),false,'Unexpected storage port '+port);console.log('Kind storage Pod exposes only S3 relay: PASS')})().catch(e=>{console.error(e);process.exit(1)});
NODE
storage_uid="$(kubectl -n projet-indiv26 exec deployment/minio -c seaweedfs -- awk '/^Uid:/ {print $2}' /proc/1/status)"
test "$storage_uid" = 1000
wait_storage() {
  local ready=0
  for attempt in $(seq 1 90); do
    logs="$(kubectl -n projet-indiv26 logs deployment/minio -c seaweedfs)"
    if grep -Fq 'becomes leader.' <<< "$logs" && grep -Fq 'added volume server' <<< "$logs" && grep -Fq 'LockRing: applying master ring update' <<< "$logs"; then ready=1; break; fi
    sleep 2
  done
  test "$ready" = 1
}
storage_probe() {
  kubectl -n projet-indiv26 exec -i deployment/catalog-service -- env PROBE_MODE="$1" node - <<'NODE'
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {S3Client,PutObjectCommand,GetObjectCommand,DeleteObjectCommand,HeadBucketCommand}=require('@aws-sdk/client-s3');
const s3=new S3Client({endpoint:process.env.S3_ENDPOINT,region:process.env.S3_REGION,forcePathStyle:true,credentials:{accessKeyId:process.env.S3_ACCESS_KEY,secretAccessKey:process.env.S3_SECRET_KEY},maxAttempts:1});
const Bucket='listing-images',Key='kind-probe/persistence.bin',bytes=Buffer.alloc(32768,42),ContentType='application/octet-stream',CacheControl='private, no-store';
(async()=>{
  await assert.rejects(s3.send(new HeadBucketCommand({Bucket:'forbidden-probe'})),e=>e.$metadata?.httpStatusCode===403);
  if(process.env.PROBE_MODE==='write') await s3.send(new PutObjectCommand({Bucket,Key,Body:bytes,ContentType,CacheControl}));
  const value=await s3.send(new GetObjectCommand({Bucket,Key}));
  assert.deepEqual(Buffer.from(await value.Body.transformToByteArray()),bytes);assert.equal(value.ContentType,ContentType);assert.equal(value.CacheControl,CacheControl);
  assert.equal((await fetch(process.env.S3_ENDPOINT+'/'+Bucket+'/'+Key)).status,403);
  console.log('Kind '+process.env.PROBE_MODE+' SHA256 '+crypto.createHash('sha256').update(bytes).digest('hex')+' PASS');
  if(process.env.PROBE_MODE==='recheck') await s3.send(new DeleteObjectCommand({Bucket,Key}));
})().catch(e=>{console.error(e.name,e.$metadata?.httpStatusCode||e.message);process.exit(1)});
NODE
}
wait_storage
storage_probe write
old_pod="$(kubectl -n projet-indiv26 get pods -l app.kubernetes.io/name=minio -o jsonpath='{.items[0].metadata.uid}')"
kubectl -n projet-indiv26 rollout restart deployment/minio >/dev/null
kubectl -n projet-indiv26 rollout status deployment/minio --timeout=240s
test "$(kubectl -n projet-indiv26 get pods -l app.kubernetes.io/name=minio -o jsonpath='{.items[0].metadata.uid}')" != "$old_pod"
wait_storage
storage_probe recheck
echo "Kind SeaweedFS PVC restart and private object bytes: PASS"
kubectl -n projet-indiv26 get deployments,services,jobs,hpa
''')
print("Prepared experimental Kind workspace; no active manifests changed in Git")


# Kind upstream documents this platform-specific export workaround for
# Docker's containerd image store. Keep all eighteen images and verify
# the configuration digest of each imported image against the archive.
replace("scripts/m7-kind-smoke.sh", '"$'+'{KIND_CMD[@]}" load docker-image --name "$'+'{CLUSTER_NAME}" "$'+'{images[@]}"', r'''[[ "$(uname -m)" == x86_64 ]]
archive="$(mktemp -p "$KIND_KUBECONFIG_DIR" images.XXXXXX.tar)"
docker image save --platform linux/amd64 --output "$archive" "${images[@]}"
python3 - "$archive" <<'PY'
import hashlib, json, sys, tarfile
with tarfile.open(sys.argv[1]) as archive:
    manifest=json.load(archive.extractfile("manifest.json"))
    with open("reports/probe/kind-image-configs.tsv","w") as out:
        for entry in manifest:
            digest=hashlib.sha256(archive.extractfile(entry["Config"]).read()).hexdigest()
            for tag in entry.get("RepoTags") or []:
                out.write(tag+"\tsha256:"+digest+"\n")
PY
"${KIND_CMD[@]}" load image-archive --name "$CLUSTER_NAME" "$archive"
node="$("${KIND_CMD[@]}" get nodes --name "$CLUSTER_NAME")"
test "$node" = "$CLUSTER_NAME-control-plane"
for image in "${images[@]}"; do
  expected="$(awk -F '\t' -v tag="$image" '$1==tag || $1=="docker.io/library/"tag {print $2}' reports/probe/kind-image-configs.tsv)"
  [[ "$expected" =~ ^sha256:[0-9a-f]{64}$ ]]
  actual="$(docker exec "$node" crictl inspecti "$image" | jq -er '.status.id')"
  test "$actual" = "$expected"
  printf '%s\t%s\tPASS\n' "$image" "$actual" >> reports/probe/kind-loaded-images.tsv
done
test "$(wc -l < reports/probe/kind-loaded-images.tsv)" -eq "${#images[@]}"
rm -f -- "$archive"
echo "Kind platform archive and all image config digests: PASS"''')
