# T1-006: Phase 0 sample project API load and Phase 1 exit gate

- **Task ID:** T1-006
- **Phase:** Phase 1 (Backend foundation)
- **Status:** done

## Objective
Verify the Phase 1 exit gate by loading the Phase 0 sample library booking project (requirements, components, data entities, API contracts, UI views, tasks, and typed edges) end-to-end through the `/api/v1` REST API, and verify clean-machine setup & OpenAPI contract completeness.

## Context
Documents to read:
- [docs/phases/PHASE_0.md](../docs/phases/PHASE_0.md)
- [docs/phases/PHASE_1.md](../docs/phases/PHASE_1.md)
- [docs/adr/README.md](../docs/adr/README.md) (`P-001`, `P-002`)

## Dependencies
- `T1-005` (`6886941`, proposals, atomic approval, revisions, decisions)

## Allowed files
- `backend/tests/contract/test_phase1_exit_gate.py`
- `docs/operations/LOCAL_DEVELOPMENT.md`
- `tasks/T1-006-phase1-sample-and-exit-gate.md`, `tasks/HANDOFF.md`

## Out of scope
- `P-001` (impact traversal + report storage) and `P-002` (approval CLI) unless accepted by the human
- `frontend/`, `mcp/`, `inference/`

## Implementation steps
1. Write a contract/integration test (`test_phase1_exit_gate.py`) that creates a workspace and project, submits a change proposal containing the full Phase 0 library booking graph (R1–R3, auth/booking/notification components, member/copy/booking entities, 3 API contracts, UI views, tasks, and typed edges), approves it atomically, and verifies nodes, edges, and revision snapshot via `/api/v1`.
2. Verify `/openapi.json` generates cleanly with all Phase 1 endpoints and schemas.
3. Run `pytest`, `ruff check`, `ruff format --check`, and `mypy src`.
4. Update `tasks/T1-006-phase1-sample-and-exit-gate.md` and `tasks/HANDOFF.md`, commit, and push to GitHub.

## Acceptance criteria
- [x] Phase 0 library booking sample project loads and approves cleanly through `/api/v1`.
- [x] `/openapi.json` is valid and includes all workspace, project, graph, proposal, revision, and decision endpoints.
- [x] `pytest`, `ruff check`, `ruff format --check`, and `mypy src` pass.

## Tests
Commands and expected result:
- `uv run --offline pytest -v` -> 25 passed (9 unit, 10 PostgreSQL integration, 6 contract)
- `uv run --offline ruff check src tests migrations` -> 0 errors
- `uv run --offline ruff format --check src tests migrations` -> 47 files formatted
- `uv run --offline mypy src` -> 0 issues in 30 source files

## Completion evidence
Commit, commands run, results, deviations:
- Implemented on `task/T1-006-phase1-sample-and-exit-gate`; all 25 tests, `ruff`, and `mypy` pass.
