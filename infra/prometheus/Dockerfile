# Local security build of Prometheus v3.16.0, not an upstream release binary.
ARG GO_IMAGE=golang:1.27.4-alpine3.24
ARG NODE_IMAGE=node:24.21.0-bookworm
ARG PROM_IMAGE=prom/prometheus:v3.16.0

FROM ${GO_IMAGE} AS source
ARG SOURCE_COMMIT=e2e28adeee2c5883d000fc82aca6008cfbf7e96d
ENV CGO_ENABLED=0 GOTOOLCHAIN=local GOSUMDB=sum.golang.org
RUN apk upgrade --no-cache && apk add --no-cache git bash gzip ca-certificates
WORKDIR /src
RUN git init \
    && git remote add origin https://github.com/prometheus/prometheus.git \
    && git fetch --depth 1 origin "${SOURCE_COMMIT}" \
    && git checkout --detach FETCH_HEAD \
    && test "$(git rev-parse HEAD)" = "${SOURCE_COMMIT}"

# Retain the upstream lock graph, replacing only the vulnerable x/net module.
# The two new checksums match the verified SEC-03 MinIO/MC lockfiles.
RUN set -eu; \
    grep -Fq 'golang.org/x/net v0.61.0 // indirect' go.mod; \
    sed -i 's|golang.org/x/net v0.61.0 // indirect|golang.org/x/net v0.62.0 // indirect|' go.mod; \
    sed -i '/^golang.org\/x\/net v0\.61\.0\(\/go\.mod\)\? /d' go.sum; \
    printf '%s\n' \
      'golang.org/x/net v0.62.0 h1:18ELalfM5+XNRwzM2nYqXsZQ9ByS1uhj2O/U7+5jqRY=' \
      'golang.org/x/net v0.62.0/go.mod h1:WgDCOTH8iwtB66T4/GfI94AHo/hhdb7Hah9NDseQfiI=' >> go.sum; \
    sort -u go.sum -o go.sum; \
    sha256sum go.mod go.sum > /tmp/locked.sha256

FROM ${NODE_IMAGE} AS ui
RUN npm install --global --ignore-scripts pnpm@11.13.0 \
    && test "$(pnpm --version)" = "11.13.0"
WORKDIR /src
COPY --from=source /src/ /src/
WORKDIR /src/web/ui
RUN pnpm install --frozen-lockfile \
    && (cd react-app && pnpm install --frozen-lockfile) \
    && CI="" pnpm run build \
    && test -f static/mantine-ui/index.html \
    && test -f static/react-app/index.html

FROM source AS build
COPY --from=ui /src/web/ui/static/ /src/web/ui/static/
RUN set -eu; \
    bash scripts/compress_assets.sh; \
    go mod download; \
    go mod verify; \
    mkdir -p /out; \
    flags="-X github.com/prometheus/common/version.Version=3.16.0-sec03 -X github.com/prometheus/common/version.Revision=${SOURCE_COMMIT} -X github.com/prometheus/common/version.Branch=sec03-local"; \
    for bin in prometheus promtool; do \
      go build -mod=readonly -trimpath -tags netgo,builtinassets -ldflags "$flags" -o "/out/$bin" "./cmd/$bin"; \
      go version -m "/out/$bin" > "/out/$bin-build-info.txt"; \
      grep -Eq 'golang.org/x/net[[:space:]]+v0\.62\.0[[:space:]]' "/out/$bin-build-info.txt"; \
      "/out/$bin" --version; \
    done; \
    sha256sum -c /tmp/locked.sha256; \
    cp go.mod go.sum LICENSE NOTICE /out/

FROM ${PROM_IMAGE}
COPY --from=build --chmod=0755 /out/prometheus /out/promtool /bin/
COPY --from=build /out/go.mod /out/go.sum /out/prometheus-build-info.txt /out/promtool-build-info.txt /out/LICENSE /out/NOTICE /usr/share/prometheus-build/
USER 65534:65534
