ARG BASE_IMAGE=python:3.12-slim
ARG builder
ARG APP_USER=app
FROM ${BASE_IMAGE} AS builder
RUN pip wheel -w /wheels .
FROM ${BASE_IMAGE}
ARG APP_USER
RUN useradd ${APP_USER}
COPY --from=builder /wheels /wheels
