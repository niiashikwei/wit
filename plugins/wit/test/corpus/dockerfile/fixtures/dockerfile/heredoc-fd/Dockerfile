FROM python:3.12-slim AS base
RUN 3<<EOF python3 /dev/fd/3
print("FROM base AS inline")
FROM base AS not-a-stage
EOF
FROM base AS worker
