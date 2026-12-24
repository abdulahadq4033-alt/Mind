# T1-005: Change Proposals and Atomic Approval

- **Task ID:** T1-005
- **Phase:** Phase 1 (Backend foundation)
- **Status:** done

## Objective
Implement change proposal creation, graph-state validation, atomic approval with `SELECT ... FOR UPDATE` project row locking and immutable revision snapshots, rejection, stale revision handling, decision node integration, and REST endpoints with unit, integration, and contract tests.

## Context
Documents to read:
- [docs/architecture/DATA_MODEL.md](../docs/architecture/DATA_MODEL.md)
- [docs/architecture/PROJECT_CONTEXT_GRAPH.md](../docs/architecture/PROJECT_CONTEXT_GRAPH.md)
- [docs/architecture/BACKEND_ARCHITECTURE.md](../docs/architecture/BACKEND_ARCHITECTURE.md)
- [docs/engineering/API_CONVENTIONS.md](../docs/engineering/API_CONVENTIONS.md)
- [docs/engineering/ERROR_HANDLING.md](../docs/engineering/ERROR_HANDLING.md)

## Dependencies
- `T1-004` (`cfba9d3`, nodes and edges domain + read APIs)

## Allowed files
- `backend/src/mind/domain/proposals.py`
- `backend/src/mind/repositories/{projects.py,nodes.py,edges.py,proposals.py,revisions.py,approvals.py}`
- `backend/src/mind/services/proposals.py`
- `backend/src/mind/api/{app.py,schemas.py,proposals.py}`
- `backend/tests/{unit,integration,contract}/**`
- `tasks/T1-005-proposals-and-approvals.md`, `tasks/HANDOFF.md`

## Out of scope
- Impact traversal (`P-001`) and approval CLI (`P-002`)
- `frontend/`, `mcp/`, `inference/`

## Implementation steps
1. Define `ProposalOperation` discriminated union and `validate_operations_against_graph` in `mind/domain/proposals.py`.
2. Add row-locking (`FOR UPDATE`) and write helpers in `ProjectRepository`, `NodeRepository`, `EdgeRepository`, plus `ProposalRepository`, `RevisionRepository`, and `ApprovalRepository`.
3. Implement `ProposalService` (`create_proposal`, `approve_proposal`, `reject_proposal`, `list_proposals`, `get_proposal`, `list_revisions`, `get_revision`, `list_decisions`).
4. Add `/proposals`, `/proposals/{id}/approve`, `/proposals/{id}/reject`, `/revisions`, and `/decisions` REST endpoints.
5. Add unit, PostgreSQL integration (atomic rollback, concurrent approval, stale revision, rejection, decision persistence, project isolation), and contract tests.

## Acceptance criteria
- [x] Proposals validate against current graph state and enforce idempotency keys.
- [x] Approval locks the project row, verifies `base_revision == current_revision`, applies operations atomically, increments `current_revision`, and writes an immutable `Revision` + `Approval`.
- [x] Stale proposals are marked `stale` and rejected with `409 stale_revision`.
- [x] Rejected proposals record `Approval(decision='rejected')` and leave the graph and revision unchanged.
- [x] Concurrent approvals against the same revision allow only one to succeed and mark the other `stale`.
- [x] `pytest`, `ruff check`, `ruff format --check`, and `mypy src` pass.

## Tests
Commands and expected result:
- `uv run --offline pytest -v` -> 23 passed (unit, PostgreSQL integration, and contract tests)
- `uv run --offline ruff check src tests migrations` -> 0 errors
- `uv run --offline ruff format --check src tests migrations` -> 46 files formatted
- `uv run --offline mypy src` -> 0 issues in 30 source files

## Completion evidence
Commit, commands run, results, deviations:
- Implemented on branch `task/T1-005-proposals-and-approvals`; all 23 tests, `ruff`, and `mypy` pass.
