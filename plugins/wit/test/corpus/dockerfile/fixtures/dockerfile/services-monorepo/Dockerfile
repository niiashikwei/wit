FROM node:20-alpine AS base
RUN corepack enable
WORKDIR /app

FROM base AS deps
COPY pnpm-lock.yaml package.json ./
RUN pnpm fetch

FROM deps AS api-build
RUN pnpm --filter api build

FROM deps AS web-build
RUN pnpm --filter web build

FROM deps AS worker-build
RUN pnpm --filter worker build

FROM base AS api
COPY --from=api-build /app/apps/api/dist ./dist
CMD ["node", "dist/main.js"]

FROM base AS web
COPY --from=web-build /app/apps/web/dist ./dist
CMD ["node", "dist/server.js"]

FROM base AS worker
COPY --from=worker-build /app/apps/worker/dist ./dist
CMD ["node", "dist/worker.js"]
