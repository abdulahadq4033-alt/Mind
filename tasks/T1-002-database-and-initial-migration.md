# T1-002: Database models and initial Alembic migration

- **Task ID:** T1-002
- **Phase:** Phase 1 (Backend foundation)
- **Status:** review

## Objective
Implement SQLAlchemy 2 ORM models matching [DATA_MODEL.md](../docs/architecture/DATA_MODEL.md), configure Alembic in `backend/migrations/`, generate and apply the initial migration against `mind-postgres` (`mind` and `mind_test`), and verify schema constraints with PostgreSQL integration tests.

## Context
Documents to read:
- [docs/architecture/DATA_MODEL.md](../docs/architecture/DATA_MODEL.md)
- [docs/architecture/PROJECT_CONTEXT_GRAPH.md](../docs/architecture/PROJECT_CONTEXT_GRAPH.md)
- [docs/architecture/BACKEND_ARCHITECTURE.md](../docs/architecture/BACKEND_ARCHITECTURE.md)
- [docs/engineering/DEVELOPMENT_STANDARDS.md](../docs/engineering/DEVELOPMENT_STANDARDS.md)
- [docs/engineering/TESTING_STRATEGY.md](../docs/engineering/TESTING_STRATEGY.md)

## Dependencies
- `T1-001` (`task/T1-001-skeleton-and-tooling`, commit `86c210c`)
- `mind-postgres` running on `127.0.0.1:5433` with `mind` and `mind_test` databases

## Allowed files
- `backend/alembic.ini`
- `backend/migrations/**`
- `backend/src/mind/repositories/**`
- `backend/tests/integration/**`
- `docs/operations/LOCAL_DEVELOPMENT.md`
- `tasks/T1-002-database-and-initial-migration.md`, `tasks/HANDOFF.md`

## Out of scope
- Domain services, REST endpoints, and Pydantic domain schemas (`T1-003`+)
- `frontend/`, `mcp/`, `cli/`, `inference/`

## Implementation steps
1. Add SQLAlchemy 2 engine/session helpers and `Base` in `backend/src/mind/repositories/db.py`.
2. Define ORM models in `backend/src/mind/repositories/models.py` for all 8 tables (`workspaces`, `projects`, `nodes`, `edges`, `revisions`, `change_proposals`, `approvals`, `implementation_reports`) with UUID PKs, JSONB columns, `(project_id, key)` unique constraint, composite FKs preventing cross-project edges, no-self-edge check, and status/provenance constraints.
3. Configure Alembic (`backend/alembic.ini`, `backend/migrations/env.py`, `script.py.mako`) reading `DATABASE_URL` from `mind.config.get_settings()`.
4. Generate initial Alembic migration (`0001_initial_schema.py`) with tested `upgrade()` and `downgrade()`.
5. Run `alembic upgrade head`, `alembic downgrade base`, and `alembic upgrade head` against `mind` and add PostgreSQL integration tests in `backend/tests/integration/test_schema.py` against `mind_test`.
6. Update `docs/operations/LOCAL_DEVELOPMENT.md` and `tasks/HANDOFF.md`.

## Acceptance criteria
- [x] All 8 tables and constraints from `DATA_MODEL.md` exist in PostgreSQL.
- [x] `alembic upgrade head`, `alembic downgrade base`, and `alembic upgrade head` succeed cleanly.
- [x] Integration tests against real PostgreSQL (`mind_test`, not SQLite) verify unique `(project_id, key)`, composite FK blocking cross-project edges, and self-edge rejection.
- [x] `pytest`, `ruff check`, `ruff format --check`, and `mypy src` pass.

## Tests
Commands and expected result:
- `uv run --offline alembic upgrade head` / `downgrade base` / `upgrade head` -> exit 0
- `uv run --offline pytest -v` -> 5 passed (1 unit, 4 PostgreSQL integration)
- `uv run --offline ruff check src tests migrations` -> 0 errors
- `uv run --offline ruff format --check src tests migrations` -> 17 files already formatted
- `uv run --offline mypy src` -> Success: no issues found in 9 source files

## Risks
- Composite foreign keys on `edges` require unique constraints on `(project_id, id)` in `nodes`.

## Completion evidence
Commit, commands run, results, deviations:
- Uncommitted on `task/T1-002-database-and-initial-migration` (awaiting human commit approval).
- Alembic `upgrade head`, `downgrade base`, `upgrade head` all exited 0 against `mind-postgres` (`127.0.0.1:5433/mind`).
- `pytest -v`: 5 passed in 1.57s (`tests/integration/test_schema.py` x4 + `tests/unit/test_health.py` x1).
- `ruff check`, `ruff format --check`, `mypy src`: all exited 0.
