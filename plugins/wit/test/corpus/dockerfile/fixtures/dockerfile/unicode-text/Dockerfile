FROM python:3.12-slim AS app
LABEL maintainer="Zoë Ångström <zoe@example.com>"
RUN echo "Grüße aus dem Container 🐳"
# FROM app AS ünicode-comment
FROM app AS i18n
ENV LANG=C.UTF-8
RUN echo "日本語" > /greeting
