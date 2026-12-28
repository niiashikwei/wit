# FROM node AS commented
ARG STAGE=build
FROM alpine:3.20 AS only
COPY --from=nowhere:latest /a /b
RUN --mount=type=bind,from=golang:1.22,source=/usr/local/go,target=/go true
RUN --mount=type=secret,id=npm_token cat /run/secrets/npm_token
