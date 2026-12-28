FROM registry.example.com:5000/team/base@sha256:4f1c2a9b0e7d8c6b5a4f3e2d1c0b9a8f7e6d5c4b3a2f1e0d9c8b7a6f5e4d3c2b AS base
FROM ghcr.io/acme/tools:v2.3.1 AS tools
FROM base
COPY --from=tools /usr/local/bin /usr/local/bin
