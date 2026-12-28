FROM node:20-alpine AS deps
RUN npm ci
FROM nginx AS proxy
FROM base AS app
COPY --from=deps /node_modules /node_modules
FROM debian:bookworm AS base
