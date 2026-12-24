# T4-003: Mind Planning Agent Harness

- **Task ID:** T4-003
- **Phase:** Phase 4 (Planning intelligence)
- **Status:** done

## Objective
Build the modular, deterministic Planning Agent execution harness on top of `T4-001` (inference port, routing, adapters, `/planning/draft`) and `T4-002` (versioned prompts, rubric, eval harness), without adding convenience helper routes or CORS changes.

## Context
Documents to read:
- [docs/phases/PHASE_4.md](../docs/phases/PHASE_4.md)
- [docs/architecture/INFERENCE_ARCHITECTURE.md](../docs/architecture/INFERENCE_ARCHITECTURE.md)
- [docs/architecture/DATA_MODEL.md](../docs/architecture/DATA_MODEL.md)
- [docs/architecture/BACKEND_ARCHITECTURE.md](../docs/architecture/BACKEND_ARCHITECTURE.md)

## Dependencies
- `T4-001` (`2d702c7`) and `T4-002` (`b0c807d`), merged to `main` (`2cd9e04`)

## Allowed files
- `backend/src/mind/repositories/{models.py,planning_sessions.py}`
- `backend/migrations/versions/0002_planning_sessions.py`
- `backend/src/mind/planning/{__init__.py,capabilities.py,context.py,orchestrator.py}`
- `backend/src/mind/services/planning_harness.py`
- `backend/src/mind/api/{app.py,schemas.py,planning.py}`
- `backend/evals/{harness_cases.json,harness_runner.py}`
- `backend/tests/{unit,integration,contract}/test_planning_harness*.py`
- `tasks/T4-003-planning-agent-harness.md`, `tasks/HANDOFF.md`

## Out of scope
- Lightweight `classify`/`extract`/`summarize` routes, CORS middleware, frontend changes
- Autonomous LLM-driven loops, LangGraph, Neo4j, Redis, vector DBs

## Implementation steps
1. Add `PlanningSession` SQLAlchemy model + Alembic migration `0002_planning_sessions.py` + `PlanningSessionRepository` (no new DB abstraction).
2. Implement `mind/planning/capabilities.py` with typed capability registry (`requirements_analysis`, `feature_decomposition`, `architecture_design`, `database_design`, `api_design`, `auth_security_planning`, `implementation_planning`, `risk_analysis`), each declaring input contract, output schema, prompt version, required context, validation rules, and capability dependencies.
3. Implement `mind/planning/context.py` for bounded, provenance-preserving context assembly from existing nodes, edges, decisions, pending proposals, and tasks.
4. Implement `mind/planning/orchestrator.py` and `mind/services/planning_harness.py` for deterministic sequential execution, resume support, contradiction/reference validation, consolidated `ChangeProposal` creation via `ProposalService`, and structured execution metadata.
5. Add REST endpoints for creating/running/resuming/inspecting planning sessions under `/api/v1/workspaces/{workspace_id}/projects/{project_id}/planning/sessions`.
6. Extend `backend/evals/` with harness-level evaluation cases and add unit, PostgreSQL integration, and contract tests (mocked providers only).

## Acceptance criteria
- [x] Planning sessions can be created, executed, inspected, and resumed on failure/interruption.
- [x] All 8 capabilities execute deterministically in dependency order with bounded, provenance-tagged context.
- [x] Invalid JSON, missing fields, nonexistent references, contradictions with approved decisions, and provider failures produce inspectable validation/execution errors without mutating approved graph state.
- [x] Consolidated output creates a `pending` `ChangeProposal` traceable to session and capabilities via `ProposalService`.
- [x] Existing `T4-001` and `T4-002` tests plus new harness tests, `pytest`, `ruff`, and `mypy` pass.

## Completion evidence
Commit, commands run, results, deviations:
- Implemented on `task/T4-003-planning-agent-harness`.
- `alembic upgrade head` applied `0002_planning_sessions`.
- `pytest -v`: 49 passed (24 unit, 14 PostgreSQL integration, 11 contract).
- `ruff format --check`, `ruff check`, `mypy src`: all exited 0 (85 files formatted, 54 source files type-checked).
