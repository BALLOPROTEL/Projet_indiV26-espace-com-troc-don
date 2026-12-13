# Preserve the official PostgreSQL 16 entrypoint and storage format.
# Rebuild the same gosu release with a patched Go toolchain; its original
# release binary embeds an older Go standard library.
ARG GO_IMAGE=golang:1.27.4-alpine3.24
ARG POSTGRES_IMAGE=postgres:16-alpine

FROM ${GO_IMAGE} AS gosu-build
ENV CGO_ENABLED=0 GOTOOLCHAIN=local GOSUMDB=sum.golang.org
RUN go install -trimpath github.com/tianon/gosu@6456aaa0f3c854d199d0f037f068eb97515b7513 \
    && go version -m /go/bin/gosu \
    && /go/bin/gosu --version

FROM ${POSTGRES_IMAGE}
RUN apk upgrade --no-cache
COPY --from=gosu-build --chmod=0755 /go/bin/gosu /usr/local/bin/gosu
RUN gosu --version \
    && test "$(gosu postgres id -u)" = "$(id -u postgres)" \
    && test "$(gosu postgres id -g)" = "$(id -g postgres)" \
    && gosu postgres postgres --version

# PostgreSQL Alpine uses UID/GID 70; keep the existing PGDATA and named-volume layout.
RUN test "$(id -u postgres):$(id -g postgres)" = 70:70 \
    && test "$(stat -c '%u:%g' "$PGDATA")" = 70:70
# Stay non-root throughout initialization, including a fresh PVC.
COPY --chmod=0755 infra/postgres/entrypoint.sh /usr/local/bin/sec03-postgres-entrypoint.sh
USER 70:70
ENTRYPOINT ["/usr/local/bin/sec03-postgres-entrypoint.sh"]
CMD ["postgres"]
