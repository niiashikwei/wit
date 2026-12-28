# Build stage
# FROM golang:1.21 AS old-build
FROM golang:1.22 AS build
    # FROM build AS indented-comment
RUN go build ./...
#FROM build AS commented
FROM build AS test
RUN go test ./...
