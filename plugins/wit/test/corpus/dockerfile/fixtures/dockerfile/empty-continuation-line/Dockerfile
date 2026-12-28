FROM node:20 AS web
WORKDIR /app
COPY . .
RUN npm ci \

    && npm run build
FROM web AS e2e
RUN npx playwright test
