# Project monitoring image: the provisioned LOT 7 dashboard uses Prometheus only.
FROM grafana/grafana:13.3.2

USER root
RUN set -eu; \
    base=/usr/share/grafana/data/plugins-bundled; \
    for plugin in \
      grafana-postgresql-datasource \
      grafana-pyroscope-datasource \
      jaeger \
      loki \
      mssql \
      mysql \
      grafana-opentsdb-datasource \
      tempo; do \
      test -d "$base/$plugin"; \
      rm -rf "$base/$plugin"; \
      test ! -e "$base/$plugin"; \
    done; \
    test -x /usr/share/grafana/bin/grafana
USER 472
