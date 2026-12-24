# T2-001: Impact traversal, implementation reports, and approval CLI

- **Task ID:** T2-001
- **Phase:** Phase 2 (Mind MCP server — prerequisites P-001 and P-002)
- **Status:** done

## Objective
Implement deterministic BFS impact traversal (`mind/domain/impact.py`), implementation report repository and service (`mind/repositories/reports.py`, `mind/services/reports.py`), and the minimal human approval CLI (`mind/cli/app.py`) so proposals can be approved/rejected before the Phase 3 UI exists.

## Context
Documents to read:
- [docs/architecture/PROJECT_CONTEXT_GRAPH.md](../docs/architecture/PROJECT_CONTEXT_GRAPH.md)
- [docs/architecture/DATA_MODEL.md](../docs/architecture/DATA_MODEL.md)
- [docs/phases/PHASE_2.md](../docs/phases/PHASE_2.md)
- [docs/mcp/MCP_TOOL_SPECIFICATIONS.md](../docs/mcp/MCP_TOOL_SPECIFICATIONS.md)

## Dependencies
- `T1-006` (`a53cdb9`)
- `P-001` and `P-002` accepted by human on 2026-12-24

## Allowed files
- `backend/pyproject.toml`
- `backend/src/mind/domain/impact.py`
- `backend/src/mind/repositories/reports.py`
- `backend/src/mind/services/reports.py`
- `backend/src/mind/cli/{__init__.py,app.py}`
- `backend/tests/{unit,integration}/**`
- `docs/adr/README.md`
- `tasks/T2-001-impact-reports-and-cli.md`, `tasks/HANDOFF.md`

## Out of scope
- Mind stdio MCP server (`T2-002`)
- `frontend/`, `inference/`

## Implementation steps
1. Implement deterministic BFS impact traversal in `mind/domain/impact.py` following `EDGE_IMPACT_DIRECTION`, visited set, depth limit (max 5), and bounded node/path output.
2. Implement `ImplementationReportRepository` and `ReportService` (idempotent report creation, `completed` requires >= 1 test entry, updates task status to `review` or `blocked`, never `done`).
3. Implement `mind/cli/app.py` (`proposals list`, `proposals approve`, `proposals reject`) using `ProposalService` and `ProjectService`.
4. Add unit tests (impact traversal on Phase 0 library scenarios + report validation), PostgreSQL integration tests (report persistence + task status transition + CLI approve/reject), and run `pytest`, `ruff`, and `mypy`.

## Acceptance criteria
- [x] BFS impact traversal returns deterministic `(node_key, distance, path)` respecting `EDGE_IMPACT_DIRECTION`, cycles, and depth limit.
- [x] `ReportService` enforces idempotency, requires tests for `completed`, and transitions task to `review`/`blocked` (never `done`).
- [x] Approval CLI lists pending proposals and approves/rejects them atomically.
- [x] `pytest`, `ruff check`, `ruff format --check`, and `mypy src` pass.

## Tests
Commands and expected result:
- `uv run --offline pytest -v` -> 29 passed
- `uv run --offline ruff check src tests migrations` -> 0 errors
- `uv run --offline ruff format --check src tests migrations` -> 54 files formatted
- `uv run --offline mypy src` -> 0 issues in 35 source files

## Completion evidence
Commit, commands run, results, deviations:
- Implemented on `task/T2-001-impact-reports-and-cli`; all 29 tests, `ruff`, and `mypy` pass.
