# T1-003: Workspaces, projects, error handling, and isolation

- **Task ID:** T1-003
- **Phase:** Phase 1 (Backend foundation)
- **Status:** review

## Objective
Implement typed domain errors, API error-mapping middleware, workspace and project repositories/services/REST endpoints under `/api/v1`, and PostgreSQL integration + contract tests verifying workspace isolation.

## Context
Documents to read:
- [docs/engineering/API_CONVENTIONS.md](../docs/engineering/API_CONVENTIONS.md)
- [docs/engineering/ERROR_HANDLING.md](../docs/engineering/ERROR_HANDLING.md)
- [docs/architecture/BACKEND_ARCHITECTURE.md](../docs/architecture/BACKEND_ARCHITECTURE.md)
- [docs/architecture/SECURITY_ARCHITECTURE.md](../docs/architecture/SECURITY_ARCHITECTURE.md)

## Dependencies
- `T1-002` (`f91d3d7`, database models and Alembic migration)

## Allowed files
- `backend/src/mind/domain/errors.py`
- `backend/src/mind/repositories/{workspaces.py,projects.py}`
- `backend/src/mind/services/{workspaces.py,projects.py}`
- `backend/src/mind/api/{app.py,deps.py,errors.py,schemas.py,workspaces.py,projects.py}`
- `backend/tests/{unit,integration,contract}/**`
- `tasks/T1-003-workspaces-and-projects.md`, `tasks/HANDOFF.md`

## Out of scope
- Nodes, edges, proposals, revisions, approvals, decisions (`T1-004`+)
- `frontend/`, `mcp/`, `cli/`, `inference/`

## Implementation steps
1. Add typed domain errors in `mind/domain/errors.py` (`NotFoundError`, `ValidationFailedError`, `StaleRevisionError`, `InvalidStateError`, `ConflictError`, `ForbiddenError`).
2. Add repository classes for `Workspace` and `Project` in `mind/repositories/` (always scoping project queries by `workspace_id`).
3. Add service classes in `mind/services/` (one service operation = one transaction).
4. Add FastAPI exception handlers (`{ "error": { "code", "message", "details" } }`), DB session dependency, and `/api/v1/workspaces` + `/api/v1/workspaces/{workspace_id}/projects` endpoints with `limit`/`cursor` pagination.
5. Add unit, PostgreSQL integration (workspace isolation), and contract tests (status codes and error envelope).

## Acceptance criteria
- [x] `POST /api/v1/workspaces`, `GET /api/v1/workspaces`, `GET /api/v1/workspaces/{workspace_id}` work with `limit`/`cursor` pagination.
- [x] `POST /api/v1/workspaces/{workspace_id}/projects`, `GET /api/v1/workspaces/{workspace_id}/projects`, `GET /api/v1/workspaces/{workspace_id}/projects/{project_id}` work and enforce `workspace_id` scoping.
- [x] Cross-workspace project access returns `404` with `{ "error": { "code", "message", "details" } }`.
- [x] `pytest`, `ruff check`, `ruff format --check`, and `mypy src` pass.

## Tests
Commands and expected result:
- `uv run --offline pytest -v` -> 11 passed (unit, PostgreSQL integration, and contract tests)
- `uv run --offline ruff check src tests migrations` -> 0 errors
- `uv run --offline ruff format --check src tests migrations` -> formatted
- `uv run --offline mypy src` -> 0 issues

## Risks
- Cursor pagination must be deterministic (order by `id` or `(name, id)`).

## Completion evidence
Commit, commands run, results, deviations:
- Uncommitted on `task/T1-003-workspaces-and-projects` (awaiting human commit approval).
- `pytest -v`: 11 passed (3 unit, 6 PostgreSQL integration, 2 contract).
- `ruff check`, `ruff format --check`, `mypy src`: all exit 0.
