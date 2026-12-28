FROM python:3.12-slim AS python-base
ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    POETRY_VERSION=1.8.3

FROM python-base AS builder
RUN pip install "poetry==$POETRY_VERSION"
WORKDIR /app
COPY pyproject.toml poetry.lock ./
RUN poetry export -f requirements.txt -o requirements.txt \
 && pip wheel --wheel-dir /wheels -r requirements.txt

FROM python-base AS production
COPY --from=builder /wheels /wheels
RUN pip install /wheels/*
COPY . /app
CMD ["gunicorn", "app:create_app()"]
