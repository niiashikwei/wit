FROM ghcr.io/graalvm/native-image-community:21 AS graal
WORKDIR /app
COPY . .
FROM graal AS native
RUN ./mvnw -Pnative native:compile \
    -DskipTests -Dfrom=graal
FROM gcr.io/distroless/base-debian12
COPY --from=native /app/target/app /app
ENTRYPOINT ["/app"]
