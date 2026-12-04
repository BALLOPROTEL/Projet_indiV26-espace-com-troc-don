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
COPY tools/prisma-migrate/package.json tools/prisma-migrate/package.json
RUN pnpm install --frozen-lockfile
COPY apps/notification-service apps/notification-service

RUN pnpm --filter notification-service build \
  && pnpm --filter notification-service deploy --prod --legacy /runtime/notification \
  && cp -a apps/notification-service/dist /runtime/notification/dist \
  && mkdir -p /runtime/notification/generated \
  && cp -a apps/notification-service/generated/prisma /runtime/notification/generated/prisma

FROM build AS migration-deps
RUN pnpm --filter @projet-indiv26/prisma-migrate deploy --prod --legacy /runtime/migrate \
  && node /runtime/migrate/node_modules/prisma/build/index.js --version

FROM ${ALPINE_IMAGE} AS migration

# Only the locked Prisma CLI dependency graph and this service's schema/migrations.
RUN apk upgrade --no-cache \
  && apk add --no-cache ca-certificates libstdc++ openssl \
  && addgroup -g 1000 -S node \
  && adduser -u 1000 -S -G node -h /home/node node

ENV NODE_ENV=production
COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=migration-deps --chown=node:node /runtime/migrate/ /migration/
COPY --from=build --chown=node:node /workspace/apps/notification-service/prisma/ /migration/prisma/
WORKDIR /migration
USER node
RUN --network=none node --version \
  && test -f node_modules/prisma/build/index.js \
  && test -f prisma/schema.prisma \
  && test -z "$(find node_modules -type d -name handlebars -print -quit)" \
  && node node_modules/prisma/build/index.js --version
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
