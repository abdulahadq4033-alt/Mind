# syntax=docker/dockerfile:1

FROM python:3.12-slim AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

WORKDIR /build

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

COPY pyproject.toml ./
COPY src ./src

RUN python -m venv /opt/venv \
    && /opt/venv/bin/pip install --upgrade pip \
    && /opt/venv/bin/pip install torch --index-url https://download.pytorch.org/whl/cpu \
    && /opt/venv/bin/pip install .

FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    MIND_DOCUMENT_STORAGE_DIR=/app/data/documents \
    MIND_MODEL_CACHE_DIR=/app/.mind_models

WORKDIR /app

RUN useradd --create-home --shell /bin/bash mind \
    && mkdir -p /app/data/documents /app/.mind_models \
    && chown -R mind:mind /app

COPY --from=builder /opt/venv /opt/venv
RUN apt-get update && apt-get install -y --no-install-recommends libatomic1 \
    && /opt/venv/bin/playwright install chromium --with-deps \
    && rm -rf /var/lib/apt/lists/*
COPY --chown=mind:mind alembic.ini ./
COPY --chown=mind:mind migrations ./migrations
COPY --chown=mind:mind src ./src

USER mind

EXPOSE 8000 8001

CMD ["uvicorn", "mind.api.app:app", "--host", "0.0.0.0", "--port", "8000"]
