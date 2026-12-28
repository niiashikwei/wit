FROM rust:1.79-alpine AS builder
WORKDIR /src
COPY . .
RUN cargo build --release --target x86_64-unknown-linux-musl
FROM scratch AS final
COPY --from=builder /src/target/x86_64-unknown-linux-musl/release/app /app
ENTRYPOINT ["/app"]
