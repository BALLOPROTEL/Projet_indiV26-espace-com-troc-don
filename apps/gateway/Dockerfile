ARG NODE_IMAGE=node:24.20.0-alpine3.24
ARG ALPINE_IMAGE=alpine:3.24.1

FROM ${NODE_IMAGE} AS build

RUN apk upgrade --no-cache

ENV PNPM_HOME=/pnpm
ENV PATH=${PNPM_HOME}:${PATH}

RUN corepack enable \
  && corepack prepare pnpm@10.24.0 --activate

WORKDIR /workspace

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/gateway/package.json apps/gateway/package.json

RUN pnpm install --frozen-lockfile

COPY apps/gateway apps/gateway

RUN pnpm --filter gateway build \
  && pnpm --filter gateway deploy --prod --legacy /runtime/gateway \
  && cp -a apps/gateway/dist /runtime/gateway/dist

FROM ${ALPINE_IMAGE} AS runtime

# Match the minimal API runtime: ship Node, not the build package managers.
RUN apk upgrade --no-cache \
  && apk add --no-cache ca-certificates dumb-init libstdc++ openssl \
  && addgroup -g 1000 -S node \
  && adduser -u 1000 -S -G node -h /home/node node \
  && mkdir -p /app \
  && chown node:node /app

ENV NODE_ENV=production
ENV PORT=3000

WORKDIR /app

COPY --from=build /usr/local/bin/node /usr/local/bin/node

COPY --from=build --chown=node:node /runtime/gateway/ ./

USER node

RUN node --version

EXPOSE 3000

ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "dist/main.js"]
