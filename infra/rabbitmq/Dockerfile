# Preserve the official RabbitMQ 4.1 entrypoint and storage format.
FROM rabbitmq:4.1-management-alpine
USER root
# The official Alpine image uses rabbitmq 100:101. Kubernetes retains its
# existing explicit 999:999/fsGroup override; never change mounted data.
RUN apk upgrade --no-cache libcrypto3 libssl3 busybox busybox-binsh ssl_client \
    && id rabbitmq \
    && stat -c '%u:%g' /var/lib/rabbitmq \
    && test "$(id -u rabbitmq):$(id -g rabbitmq)" = 100:101 \
    && test "$(stat -c '%u:%g' /var/lib/rabbitmq)" = 100:101
USER 100:101
