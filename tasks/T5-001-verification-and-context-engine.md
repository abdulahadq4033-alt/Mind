# T5-001: Traceability, drift detection, and budgeted context packs

- **Task ID:** T5-001
- **Phase:** Phase 5 (Verification and context engine)
- **Status:** done

## Objective
Implement Phase 5 verification and context capabilities per [PHASE_5.md](../docs/phases/PHASE_5.md):
1. Requirement-to-task traceability traversal (`mind/domain/verification.py`).
2. OpenAPI and PostgreSQL database schema drift detection comparing approved graph nodes (`api_contract`, `data_entity`) against live OpenAPI paths and PostgreSQL tables/columns, with documented known limits & false positives.
3. Budgeted context packaging (`max_nodes`, `max_chars`) returning deterministic, size-bounded subgraphs.
4. REST endpoints under `/api/v1/workspaces/{workspace_id}/projects/{project_id}/verification/`.

## Context
Documents to read:
- [docs/phases/PHASE_5.md](../docs/phases/PHASE_5.md)
- [docs/architecture/PROJECT_CONTEXT_GRAPH.md](../docs/architecture/PROJECT_CONTEXT_GRAPH.md)
- [docs/engineering/API_CONVENTIONS.md](../docs/engineering/API_CONVENTIONS.md)

## Dependencies
- `T4-002` (`b0c807d`, merged to `main`)

## Allowed files
- `backend/src/mind/domain/verification.py`
- `backend/src/mind/services/verification.py`
- `backend/src/mind/api/{app.py,schemas.py,verification.py}`
- `backend/tests/{unit,integration,contract}/test_verification*.py`
- `docs/phases/PHASE_5.md`
- `tasks/T5-001-verification-and-context-engine.md`, `tasks/HANDOFF.md`

## Out of scope
- General AST/code conformance (explicitly marked unresolved research in `PHASE_5.md`)
- `frontend/`

## Implementation steps
1. Implement pure domain functions in `mind/domain/verification.py`:
   - `trace_requirement_to_tasks`: BFS from a `requirement` node across `satisfies`/`depends_on`/`implements` edges to linked `task` nodes + intermediate path.
   - `detect_openapi_drift`: compares `api_contract` nodes (`method`, `path`) against an OpenAPI `paths` dict (detects missing endpoints and undocumented live endpoints).
   - `detect_schema_drift`: compares `data_entity` nodes (`title` / `table`, `fields`) against live PostgreSQL tables/columns (detects missing tables and missing columns).
   - `build_context_pack`: packages nodes and connecting edges around seed keys within strict `max_nodes` and `max_chars` budgets, reporting `truncated`.
2. Implement `VerificationService` in `mind/services/verification.py` (workspace/project-isolated, reading live PostgreSQL schema via SQLAlchemy `inspect` for schema drift).
3. Add REST endpoints in `mind/api/verification.py`:
   - `GET .../verification/traceability/{requirement_id}`
   - `POST .../verification/drift` (accepts optional OpenAPI spec dict; inspects live DB schema)
   - `POST .../verification/context-pack`
4. Add unit, PostgreSQL integration, and contract tests covering seeded API & schema deviations, traceability, budgeted context packs, and documented known limits.

## Acceptance criteria
- [x] Seeded API and schema deviations are detected.
- [x] Known limits and false positives are documented in `docs/phases/PHASE_5.md`.
- [x] Traceability query from requirement to task works.
- [x] Context packs respect `max_nodes` and `max_chars` budgets.
- [x] `pytest`, `ruff check`, `ruff format --check`, and `mypy src` pass.

## Tests
Commands and expected result:
- `uv run --offline --no-sync pytest -v` -> 41 passed
- `uv run --offline --no-sync ruff check src tests migrations evals` -> 0 errors
- `uv run --offline --no-sync ruff format --check src tests migrations evals` -> 74 files formatted
- `uv run --offline --no-sync mypy src` -> 0 issues in 48 source files

## Completion evidence
Commit, commands run, results, deviations:
- Implemented on `task/T5-001-verification-and-context-engine`; all 41 tests, `ruff`, and `mypy` pass.
