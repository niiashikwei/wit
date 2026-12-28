FROM node:20 AS deps
RUN --mount=type=secret,id=npmrc,target=/root/.npmrc npm ci
RUN --mount=type=ssh git clone git@github.com:acme/private.git
RUN curl -fsSL https://ci-bot:not-a-real-token@git.example.com/archive.tgz | tar xz
FROM deps AS app
