# syntax=docker/dockerfile:1
FROM alpine:3.20 AS gen
RUN <<EOF
set -e
mkdir -p /out
FROM scratch AS phantom
EOF
FROM gen AS out
COPY <<-CONF /etc/app.conf
	FROM out AS conf
	key=value
	CONF
RUN cat /etc/app.conf
