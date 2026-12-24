# Local development

Only commands actually run and verified in this repository are listed below.

## Install backend dependencies

```powershell
cd backend
uv sync --no-cache
```

## Test, lint, format, and type-check (verified)

```powershell
cd backend
uv run --offline pytest -v
uv run --offline ruff check src tests
uv run --offline ruff format --check src tests
uv run --offline mypy src
```

## Run API (pending database / T1-002 for persistence)

```powershell
cd backend
uv run uvicorn mind.api.app:app --reload --host 127.0.0.1 --port 8000
```

## Start Mind stdio MCP server

```powershell
cd backend
uv run --offline python -m mind.mcp.server
```

## Database (verified)

```powershell
docker compose up -d --wait postgres
```

Runs `postgres:17` on `127.0.0.1:5433` with `mind` and `mind_test` databases.

## Migrate (verified)

```powershell
cd backend
uv run --offline alembic upgrade head
uv run --offline alembic downgrade base
uv run --offline alembic upgrade head
```
