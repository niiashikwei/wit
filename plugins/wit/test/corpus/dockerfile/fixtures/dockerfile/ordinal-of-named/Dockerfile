FROM node:20 AS first
RUN npm run build
FROM nginx:alpine
COPY --from=0 /app/dist /usr/share/nginx/html
COPY --from=first /etc/hosts /tmp/hosts
