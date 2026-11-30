ARG NODE_IMAGE=node:24.20.0-alpine3.24
ARG ALPINE_IMAGE=alpine:3.24.1

FROM ${NODE_IMAGE} AS build
RUN apk upgrade --no-cache \
  && apk add --no-cache openssl
ENV PNPM_HOME=/pnpm
ENV PATH=${PNPM_HOME}:${PATH}
ENV COREPACK_HOME=/opt/corepack

RUN mkdir -p "${COREPACK_HOME}" \
  && corepack enable \
  && corepack prepare pnpm@10.24.0 --activate \
  && chmod -R a+rX "${COREPACK_HOME}"

WORKDIR /workspace
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/notification-service/package.json apps/notification-service/package.json
RUN pnpm install --frozen-lockfile
COPY apps/notification-service apps/notification-service

RUN pnpm --filter notification-service build \
  && pnpm --filter notification-service deploy --prod --legacy /runtime/notification \
  && cp -a apps/notification-service/dist /runtime/notification/dist \
  && mkdir -p /runtime/notification/generated \
  && cp -a apps/notification-service/generated/prisma /runtime/notification/generated/prisma

FROM ${ALPINE_IMAGE} AS migration

# Retain the installed workspace and Prisma CLI, but not npm/Corepack/pnpm.
# The CLI uses the same schema and migration files as the original pnpm script.
RUN apk upgrade --no-cache \
  && apk add --no-cache ca-certificates libstdc++ openssl \
  && addgroup -g 1000 -S node \
  && adduser -u 1000 -S -G node -h /home/node node

ENV NODE_ENV=production
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=build --chown=node:node /workspace/ /workspace/
WORKDIR /workspace/apps/notification-service
USER node
RUN node --version \
  && test -f node_modules/prisma/build/index.js \
  && test -f prisma/schema.prisma
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy", "--schema", "prisma/schema.prisma"]

FROM ${ALPINE_IMAGE} AS runtime

# Match the minimal API runtime: ship Node, not the build package managers.
RUN apk upgrade --no-cache \
  && apk add --no-cache ca-certificates dumb-init libstdc++ openssl \
  && addgroup -g 1000 -S node \
  && adduser -u 1000 -S -G node -h /home/node node \
  && mkdir -p /app \
  && chown node:node /app
ENV NODE_ENV=production
ENV PORT=3103
WORKDIR /app

COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=build --chown=node:node /runtime/notification/ ./
USER node
RUN node --version
EXPOSE 3103
ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "dist/main.js"]
