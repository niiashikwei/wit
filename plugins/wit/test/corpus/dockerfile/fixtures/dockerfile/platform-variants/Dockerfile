FROM --platform=$BUILDPLATFORM alpine:3.20 AS cross
FROM --platform=${TARGETPLATFORM:-linux/amd64} cross AS target-cross
FROM --platform=linux/arm/v7 debian:bookworm AS armv7
FROM --platform="linux/riscv64" debian:sid AS riscv
