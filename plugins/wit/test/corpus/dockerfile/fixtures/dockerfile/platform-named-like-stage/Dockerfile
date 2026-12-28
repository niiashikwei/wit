FROM node:20 AS linux
RUN node --version
FROM --platform=linux alpine:3.20 AS tool
FROM --platform=linux/arm64 linux AS arm-node
