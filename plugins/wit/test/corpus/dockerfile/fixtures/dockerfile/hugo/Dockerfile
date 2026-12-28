FROM hugomods/hugo:exts AS builder
COPY . /src
RUN hugo --minify --gc
FROM nginx:stable-alpine AS server
COPY --from=builder /src/public /usr/share/nginx/html
