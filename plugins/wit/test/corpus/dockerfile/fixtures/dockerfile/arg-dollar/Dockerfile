ARG BASE=deps
FROM node:20 AS deps
RUN npm ci
FROM $BASE AS app
FROM ${BASE} AS app2
FROM ${BASE:-deps} AS app3
