FROM node:20-alpine AS build.v2
RUN npm ci
FROM build.v2 AS test_unit
RUN npm test
FROM build.v2 AS stage2
RUN npm run build
FROM stage2 AS pkg-final
RUN npm pack
