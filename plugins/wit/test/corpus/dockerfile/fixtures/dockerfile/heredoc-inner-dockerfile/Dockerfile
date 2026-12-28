FROM docker:27-cli AS dind
RUN mkdir -p /build
RUN <<EOF cat > /build/Dockerfile
FROM alpine:3.20 AS inner-a
FROM inner-a AS inner-b
FROM dind AS inner-c
COPY --from=inner-a / /
EOF
RUN docker build -t inner /build
