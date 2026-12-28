FROM alpine:3.20
RUN apk add --no-cache curl
FROM debian:bookworm
COPY --from=0 /usr/bin/curl /usr/local/bin/curl
FROM busybox
COPY --from=1 /usr/local/bin/curl /bin/curl
