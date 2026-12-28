FROM gcc:14 AS toolchain
RUN apt-get update && apt-get install -y cmake ninja-build
FROM toolchain AS configure
COPY . /src
RUN cmake -S /src -B /build -G Ninja -DCMAKE_BUILD_TYPE=Release
FROM configure AS compile
RUN cmake --build /build
FROM compile AS ctest
RUN ctest --test-dir /build
FROM debian:bookworm-slim
COPY --from=compile /build/bin/tool /usr/local/bin/tool
