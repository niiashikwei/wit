FROM python:3.12-alpine AS app
RUN <<'PY' python3 - && <<"SH" sh
print("hello")
FROM python:3.12 AS fake-one
PY
FROM app AS fake-two
SH
FROM app AS lint
RUN pip install ruff && ruff check .
