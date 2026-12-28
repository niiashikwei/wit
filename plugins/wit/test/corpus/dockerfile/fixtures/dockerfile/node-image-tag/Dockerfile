FROM node:20 AS node
RUN corepack enable
FROM node AS app
WORKDIR /app
COPY . .
FROM node:20-slim AS slim
COPY --from=app /app /app
