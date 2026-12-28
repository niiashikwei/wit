FROM node:20 AS Assets
RUN npm run build
FROM nginx AS WEB
COPY --from=assets /app/dist /usr/share/nginx/html
FROM Web AS web-debug
