FROM golang:1.22 AS gobuild
RUN go build -o /out/app .
FROM node:20 AS jsbuild
RUN npm run build
FROM alpine:3.20 AS final
COPY --from=gobuild /out/app /usr/local/bin/app
COPY --link --from=jsbuild /app/dist /srv
COPY --from=jsbuild --chown=1000:1000 /app/package.json /srv/
COPY --from=docker.io/library/busybox:1.36 /bin/busybox /bin/busybox
RUN --mount=from=gobuild,target=/mnt true
