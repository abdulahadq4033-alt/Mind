# T1-001: Backend skeleton, tooling, and Docker Compose

- **Task ID:** T1-001
- **Phase:** Phase 1 (Backend foundation — Phase 0 gate overridden by human approval on 2026-12-24)
- **Status:** review

## Objective
Create the Phase 1 backend repository layout, Python project configuration (`uv` + `pyproject.toml`), lint/type/test tooling (`ruff`, `mypy`, `pytest`), minimal FastAPI `/health` entrypoint, and PostgreSQL Docker Compose setup.

## Context
Documents to read:
- [docs/phases/PHASE_1.md](../docs/phases/PHASE_1.md)
- [docs/architecture/BACKEND_ARCHITECTURE.md](../docs/architecture/BACKEND_ARCHITECTURE.md)
- [docs/engineering/DEVELOPMENT_STANDARDS.md](../docs/engineering/DEVELOPMENT_STANDARDS.md)
- [docs/operations/DOCKER_SETUP.md](../docs/operations/DOCKER_SETUP.md)

## Dependencies
- `uv` 0.11.33 with `cpython-3.12.13`
- Docker Desktop (for running PostgreSQL)

## Allowed files
- `.gitignore`, `.env.example`, `docker-compose.yml`
- `backend/**`
- `tasks/T1-001-skeleton-and-tooling.md`, `tasks/HANDOFF.md`
- `docs/operations/LOCAL_DEVELOPMENT.md`, `docs/operations/ENVIRONMENT_SETUP.md`

## Out of scope
- Database schema, Alembic migrations, domain models, and REST endpoints beyond `/health` (`T1-002`+)
- `frontend/` (handled by separate agent)
- `mcp/`, `cli/`, `inference/` folders (future phases)

## Implementation steps
1. Add `.gitignore`, `.env.example`, and `docker-compose.yml` for PostgreSQL 17.
2. Create `backend/pyproject.toml` with pinned dependencies and Ruff/Mypy/Pytest configuration.
3. Create `backend/src/mind/{domain,services,repositories,api}/`, `backend/migrations/`, and `backend/tests/{unit,integration,contract}/`.
4. Add `mind/config.py` and `mind/api/app.py` (`/health` endpoint) with a smoke test.
5. Install dependencies via `uv sync` and run `pytest`, `ruff check`, `ruff format --check`, and `mypy`.

## Acceptance criteria
- [x] `uv sync` resolves and installs all backend and dev dependencies cleanly.
- [x] `uv run pytest`, `uv run ruff check`, `uv run ruff format --check`, and `uv run mypy src` pass.
- [x] `docker-compose.yml` satisfies all rules in `DOCKER_SETUP.md`.
- [x] `docs/operations/LOCAL_DEVELOPMENT.md` and `tasks/HANDOFF.md` reflect exact tested commands.

## Tests
Commands and expected result:
- `uv run --offline pytest -v` -> 1 passed (`tests/unit/test_health.py::test_health_returns_ok`)
- `uv run --offline ruff check src tests` -> All checks passed!
- `uv run --offline ruff format --check src tests` -> 12 files already formatted
- `uv run --offline mypy src` -> Success: no issues found in 7 source files

## Risks
- Docker Desktop daemon is currently stopped; PostgreSQL container startup cannot be verified until Docker Desktop is started.

## Completion evidence
Commit, commands run, results, deviations:
- Uncommitted on branch `task/T1-001-skeleton-and-tooling` (awaiting human commit approval).
- `uv sync --no-cache` (in `backend/`): resolved 39, installed 38 packages, generated `backend/uv.lock`.
- `uv run --offline pytest -v`: 1 passed in 1.76s.
- `uv run --offline ruff check src tests`: exit 0.
- `uv run --offline ruff format --check src tests`: exit 0 (12 files already formatted).
- `uv run --offline mypy src`: exit 0 (7 source files).
