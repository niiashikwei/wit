ARG REGISTRY=ghcr.io/acme
ARG BASE_TAG=2024.07
ARG runtime
ARG NODE_VERSION
FROM ${REGISTRY}/base:${BASE_TAG} AS runtime
FROM runtime AS app
ARG NODE_VERSION
ARG runtime=ignored
