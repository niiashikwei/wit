FROM golang:1.22 AS modules
COPY go.mod go.sum /m/
RUN cd /m && go mod download

FROM golang:1.22 AS builder
RUN --mount=from=modules,source=/go/pkg/mod,target=/go/pkg/mod \
    --mount=type=bind,target=. \
    go build -o /bin/svc ./cmd/svc

FROM scratch
COPY --from=builder /bin/svc /svc
