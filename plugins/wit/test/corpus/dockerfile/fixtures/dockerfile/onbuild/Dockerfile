FROM node:20 AS onbuild-base
WORKDIR /app
ONBUILD COPY package.json ./
ONBUILD RUN npm ci
FROM onbuild-base AS consumer
COPY . .
