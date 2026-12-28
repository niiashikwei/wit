FROM alpine:3.20 AS base
RUN --mount=type=cache,target=/var/cache/apk \
    <<EOF sh
apk add curl
FROM base AS in-body
EOF
FROM base AS next
