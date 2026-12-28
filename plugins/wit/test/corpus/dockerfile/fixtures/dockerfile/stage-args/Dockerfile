FROM golang:1.22 AS build
ARG VERSION=0.0.0-dev
ARG package
ENV CGO_ENABLED=0
RUN go build -ldflags "-X main.version=${VERSION}" -o /out/app .
FROM build AS package
RUN tar czf /out/app.tgz -C /out app
