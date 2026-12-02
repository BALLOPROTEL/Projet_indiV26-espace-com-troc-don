# Preserve the official RabbitMQ 4.1 entrypoint and storage format.
FROM rabbitmq:4.1-management-alpine
USER root
RUN apk upgrade --no-cache libcrypto3 libssl3 busybox busybox-binsh ssl_client \
    && test "$(id -u rabbitmq):$(id -g rabbitmq)" = 999:999 \
    && test "$(stat -c '%u:%g' /var/lib/rabbitmq)" = 999:999
USER 999:999
