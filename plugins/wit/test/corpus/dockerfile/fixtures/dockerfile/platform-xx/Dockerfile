FROM --platform=$BUILDPLATFORM tonistiigi/xx:1.4.0 AS xx
FROM --platform=$BUILDPLATFORM golang:1.22-alpine AS build
COPY --from=xx / /
ARG TARGETPLATFORM
RUN xx-go build -o /out/app . && xx-verify /out/app
FROM --platform=linux/amd64 alpine:3.20 AS amd64-base
FROM --platform=$TARGETPLATFORM build AS final-build
