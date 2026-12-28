FROM node:20 AS cache-seed
RUN mkdir -p /root/.npm
FROM node:20 AS web
WORKDIR /app
COPY . .
RUN --mount=type=cache,target=/root/.npm,from=cache-seed,source=/root/.npm npm ci
