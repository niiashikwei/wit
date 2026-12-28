FROM nginx:1.27 AS web
ADD <<EOF /etc/nginx/conf.d/default.conf
server {
  listen 80;
}
FROM web AS inside-add
EOF
FROM web AS hardened
RUN rm -rf /usr/share/nginx/html/index.html
