FROM ghcr.io/astral-sh/uv:python3.11-bookworm-slim

WORKDIR /app

# Manifests only, so a source edit does not invalidate the dependency layer.
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev

COPY app ./app

ENV PATH="/app/.venv/bin:$PATH"

EXPOSE 3004
# compose overrides this for the worker (python -m app.worker).
CMD ["uv", "run", "--frozen", "--no-dev", "python", "-m", "app.main"]
