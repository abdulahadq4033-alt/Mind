# T1-004: Graph domain schemas, nodes, and edges read endpoints

- **Task ID:** T1-004
- **Phase:** Phase 1 (Backend foundation)
- **Status:** review

## Objective
Implement pure domain rules and typed Pydantic schemas for all 10 node types and 5 edge types from [PROJECT_CONTEXT_GRAPH.md](../docs/architecture/PROJECT_CONTEXT_GRAPH.md), repository/service read operations (scoped by workspace and project), and read-only `/api/v1` endpoints for nodes and edges. (Mutations go only through proposals in `T1-005` per `API_CONVENTIONS.md`.)

## Context
Documents to read:
- [docs/architecture/PROJECT_CONTEXT_GRAPH.md](../docs/architecture/PROJECT_CONTEXT_GRAPH.md)
- [docs/architecture/DATA_MODEL.md](../docs/architecture/DATA_MODEL.md)
- [docs/engineering/API_CONVENTIONS.md](../docs/engineering/API_CONVENTIONS.md)

## Dependencies
- `T1-003` (workspaces and projects)

## Allowed files
- `backend/src/mind/domain/{graph.py,__init__.py}`
- `backend/src/mind/repositories/{nodes.py,edges.py}`
- `backend/src/mind/services/graph.py`
- `backend/src/mind/api/{app.py,schemas.py,graph.py}`
- `backend/tests/{unit,integration,contract}/**`
- `tasks/T1-004-nodes-and-edges.md`, `tasks/HANDOFF.md`

## Out of scope
- Direct `POST`/`PATCH`/`DELETE` on nodes or edges (all graph mutations go through proposals in `T1-005`)
- Proposals, approvals, revisions (`T1-005`)

## Implementation steps
1. Define `NodeType`, `EdgeType`, `Provenance`, `TaskStatus`, `NodeStatus`, and per-node-type `data` schemas + validation helper in `mind/domain/graph.py` (no FastAPI/SQLAlchemy imports).
2. Add `NodeRepository` and `EdgeRepository` (project-scoped list with `limit`/`cursor` pagination, optional `type`/`status` filters, and get by `id` or `key`).
3. Add `GraphReadService` enforcing `workspace_id` + `project_id` isolation.
4. Add read endpoints:
   - `GET /api/v1/workspaces/{workspace_id}/projects/{project_id}/nodes`
   - `GET /api/v1/workspaces/{workspace_id}/projects/{project_id}/nodes/{node_id}`
   - `GET /api/v1/workspaces/{workspace_id}/projects/{project_id}/edges`
5. Add unit, PostgreSQL integration, and contract tests.

## Acceptance criteria
- [x] All 10 node types and 5 edge types validate in `mind.domain.graph`.
- [x] `GET .../nodes`, `GET .../nodes/{node_id}`, and `GET .../edges` enforce workspace + project isolation and cursor pagination.
- [x] `pytest`, `ruff check`, `ruff format --check`, and `mypy src` pass.

## Tests
Commands and expected result:
- `uv run --offline pytest -v` -> 15 passed (unit, PostgreSQL integration, and contract tests)
- `uv run --offline ruff check src tests migrations` -> 0 errors
- `uv run --offline ruff format --check src tests migrations` -> formatted
- `uv run --offline mypy src` -> 0 issues

## Risks
- Keep `mind/domain/graph.py` free of FastAPI/SQLAlchemy imports per `BACKEND_ARCHITECTURE.md`.

## Completion evidence
Commit, commands run, results, deviations:
- Uncommitted on `task/T1-004-nodes-and-edges` (awaiting human commit approval).
- `pytest -v`: 15 passed.
- `ruff check`, `ruff format --check`, `mypy src`: all exit 0.
