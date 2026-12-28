FROM alpine:3.20
FROM busybox:1.36
FROM debian:bookworm AS named
COPY --from=1 /bin/busybox /bin/busybox
FROM named
FROM NAMED
COPY --from=named /etc/os-release /etc/os-release
