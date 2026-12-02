# Project monitoring image: the provisioned LOT 7 dashboard uses Prometheus only.
FROM grafana/grafana:13.3.2

USER root
# Refresh the Alpine security packages together to keep OpenSSL ABI compatibility.
RUN apk upgrade --no-cache libcrypto3 libssl3 busybox busybox-binsh ssl_client
RUN set -eux; \
    base=/usr/share/grafana/data/plugins-bundled; \
    for plugin in \
      grafana-postgresql-datasource \
      grafana-pyroscope-datasource \
      jaeger \
      loki \
      mssql \
      mysql \
      opentsdb \
      tempo; do \
      test -d "$base/$plugin" || { echo "Expected plugin missing: $base/$plugin" >&2; exit 1; }; \
      rm -rf "$base/$plugin"; \
      test ! -e "$base/$plugin"; \
    done; \
    test -x /usr/share/grafana/bin/grafana
USER 472
