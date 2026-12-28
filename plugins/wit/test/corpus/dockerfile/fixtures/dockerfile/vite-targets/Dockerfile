FROM node:20-alpine AS development
WORKDIR /app
COPY . .
RUN npm ci
CMD ["npm", "run", "dev"]

FROM development AS builder
RUN npm run build

FROM nginx:alpine AS production
COPY --from=builder /app/dist /usr/share/nginx/html
