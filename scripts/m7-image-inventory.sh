# Shared inventory of locally built Kind images. Sourced by smoke and CI scan.
# The strict first increment scans application and migration images only.
M7_APPLICATION_IMAGES=(
  projet-indiv26-gateway:m7-local
  projet-indiv26-catalog-service:m7-local
  projet-indiv26-catalog-migrate:m7-local
  projet-indiv26-marketplace-service:m7-local
  projet-indiv26-marketplace-migrate:m7-local
  projet-indiv26-notification-service:m8-local
  projet-indiv26-notification-migrate:m8-local
  projet-indiv26-commerce-service:l5a-local
  projet-indiv26-commerce-migrate:l5a-local
  projet-indiv26-web:m7-local
)
M7_INFRASTRUCTURE_IMAGES=(
  projet-indiv26-prometheus:sec03-local
  projet-indiv26-grafana:sec03-local
  projet-indiv26-postgres:sec03-local
  projet-indiv26-rabbitmq:sec03-local
  projet-indiv26-keycloak:m7-local
  projet-indiv26-minio:lot9b-local
  projet-indiv26-minio-bootstrap:lot9b-local
)

# Compose service names in the same order as the Kind application inventory.
M6_APPLICATION_SERVICES=(
  gateway catalog-service catalog-migrate marketplace-service marketplace-migrate
  notification-service notification-migrate commerce-service commerce-migrate web
)
