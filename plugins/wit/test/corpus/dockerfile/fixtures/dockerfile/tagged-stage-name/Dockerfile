FROM golang:1.22 AS build
RUN go build ./...
FROM build:latest AS cached
FROM build AS real
