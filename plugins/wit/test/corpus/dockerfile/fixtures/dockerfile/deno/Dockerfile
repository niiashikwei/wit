FROM denoland/deno:alpine-1.46.3 AS deno
WORKDIR /app
COPY . .
RUN deno cache main.ts
FROM deno AS check
RUN deno check main.ts && deno lint
FROM deno
USER deno
CMD ["run", "--allow-net", "main.ts"]
