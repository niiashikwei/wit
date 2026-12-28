FROM ubuntu:24.04 AS base
RUN apt-get update && apt-get install -y \
    build-essential \
    curl \
FROM base AS ghost
RUN echo "still base"
FROM base AS real
RUN make
