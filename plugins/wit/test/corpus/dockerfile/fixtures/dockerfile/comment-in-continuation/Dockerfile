FROM debian:bookworm-slim AS runtime
RUN apt-get update \
# FROM runtime AS sneaky
 && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/*
FROM runtime AS debug
RUN apt-get update && apt-get install -y gdb
