FROM \
  --platform=$BUILDPLATFORM \
  node:20 \
  AS \
  builder
RUN npm ci
FROM \
  builder \
  AS tester
RUN npm test
