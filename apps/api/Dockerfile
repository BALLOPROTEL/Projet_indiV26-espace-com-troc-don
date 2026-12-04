ARG NODE_IMAGE=node:24.20.0-alpine3.24
ARG ALPINE_IMAGE=alpine:3.24.1

FROM ${NODE_IMAGE} AS build

# Refresh the pinned Alpine base to current 3.24 security revisions
# (musl >=1.2.6-r3, zlib >=1.3.2-r1); keep the Trivy gate enabled.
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
COPY apps/api/package.json apps/api/package.json
COPY tools/prisma-migrate/package.json tools/prisma-migrate/package.json

RUN pnpm install --frozen-lockfile

COPY apps/api apps/api

RUN pnpm db:generate \
  && pnpm api:build \
  && pnpm --filter api deploy --prod --legacy /runtime/api \
  && GENERATED_PRISMA_CLIENT="$(find /workspace/node_modules/.pnpm -type d -path '*/node_modules/.prisma/client' -print -quit)" \
  && RUNTIME_PRISMA_PACKAGE="$(find /runtime/api/node_modules/.pnpm -type d -path '*/node_modules/@prisma/client' -print -quit)" \
  && test -n "${GENERATED_PRISMA_CLIENT}" \
  && test -n "${RUNTIME_PRISMA_PACKAGE}" \
  && RUNTIME_PACKAGE_NODE_MODULES="$(dirname "$(dirname "${RUNTIME_PRISMA_PACKAGE}")")" \
  && mkdir -p "${RUNTIME_PACKAGE_NODE_MODULES}/.prisma/client" \
  && cp -a "${GENERATED_PRISMA_CLIENT}/." "${RUNTIME_PACKAGE_NODE_MODULES}/.prisma/client/" \
  && test -f "${RUNTIME_PACKAGE_NODE_MODULES}/.prisma/client/default.js"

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
COPY --from=build --chown=node:node /workspace/apps/api/prisma/ /migration/prisma/
WORKDIR /migration
USER node
RUN --network=none node --version \
  && test -f node_modules/prisma/build/index.js \
  && test -f prisma/schema.prisma \
  && test -z "$(find node_modules -type d -name handlebars -print -quit)" \
  && node node_modules/prisma/build/index.js --version
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy", "--schema", "prisma/schema.prisma"]

FROM ${ALPINE_IMAGE} AS runtime

RUN apk upgrade --no-cache \
  && apk add --no-cache \
      ca-certificates \
      dumb-init \
      libstdc++ \
      openssl \
  && addgroup -g 1000 -S node \
  && adduser -u 1000 -S -G node -h /home/node node \
  && mkdir -p /app \
  && chown node:node /app

ENV NODE_ENV=production
ENV PORT=3000

WORKDIR /app

COPY --from=build /usr/local/bin/node /usr/local/bin/node
COPY --from=build --chown=node:node /runtime/api/ ./

USER node

EXPOSE 3000

ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "dist/main.js"]
