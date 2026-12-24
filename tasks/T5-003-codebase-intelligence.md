# T5-003: Codebase Intelligence & Boundary Enforcement (Tach + Grimp)

- **Task ID:** T5-003
- **Phase:** Phase 5 / Ecosystem Priority 4
- **Status:** done

## Objective
Integrate **Tach** (`tach-org/tach`, MIT) for Mind's modular-monolith boundary enforcement (`backend/tach.toml`) and **Grimp** (`python-grimp/grimp`, BSD-2-Clause) for programmatic Python import graph analysis and component-level architecture drift detection.

## Context
Documents to read:
- [docs/open-source-ecosystem/CODEBASE_INTELLIGENCE.md](../docs/open-source-ecosystem/CODEBASE_INTELLIGENCE.md)
- [docs/architecture/BACKEND_ARCHITECTURE.md](../docs/architecture/BACKEND_ARCHITECTURE.md)

## Dependencies
- `T4-004` (`b4266bd`, merged to `main`)

## Allowed files
- `backend/pyproject.toml`, `backend/uv.lock`, `backend/tach.toml`
- `backend/src/mind/codebase/{__init__.py,python_analyzer.py}`
- `backend/src/mind/services/verification.py`
- `backend/src/mind/api/{schemas.py,verification.py}`
- `backend/tests/{unit/test_codebase_analyzer.py,contract/test_codebase_drift_api.py}`
- `tasks/T5-003-codebase-intelligence.md`, `tasks/HANDOFF.md`

## Out of scope
- `frontend/` (Next.js frontend handled by separate agent)
- Tree-sitter / SCIP multi-language indexers (future task)

## Implementation steps
1. Add pinned `tach` and `grimp` to `backend/pyproject.toml` via `uv add --no-cache`.
2. Add `backend/tach.toml` enforcing Mind's modular-monolith boundaries (`domain` -> zero internal layer deps; `repositories` -> `domain`; `services` -> `domain`, `repositories`, `inference`, `planning`; `api|mcp|cli` -> `services`, `domain`, `inference`, `planning`) and verify `tach check`.
3. Implement `mind/codebase/python_analyzer.py` using `grimp.build_graph` to inspect Python package modules and import edges, and detect component-level architecture drift (`missing_module`, `undocumented_dependency`).
4. Add `POST /api/v1/workspaces/{workspace_id}/projects/{project_id}/verification/codebase-drift` endpoint.
5. Add unit and contract tests, run `tach check`, `pytest`, `ruff`, `mypy`, commit, and push to GitHub.

## Acceptance criteria
- [ ] `tach check` passes on `backend/src/mind`.
- [ ] `grimp` analyzer extracts module dependencies and detects seeded component/dependency drift.
- [ ] `pytest`, `ruff check`, `ruff format --check`, and `mypy src` pass.

## Completion evidence
Commit, commands run, results, deviations:
- In progress.
