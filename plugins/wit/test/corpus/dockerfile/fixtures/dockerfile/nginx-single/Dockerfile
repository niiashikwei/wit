# FROM node:20 AS build (built in CI instead)
FROM nginx:1.27-alpine
COPY ./dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
