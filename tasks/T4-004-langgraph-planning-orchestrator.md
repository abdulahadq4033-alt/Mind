# T4-004: LangGraph & LangChain Planning Orchestrator

- **Task ID:** T4-004
- **Phase:** Phase 4 / Ecosystem Priority 1 (`ADR-0002` accepted)
- **Status:** done

## Objective
Port `PlanningOrchestrator` (`mind/planning/orchestrator.py`) onto a compiled **LangGraph** `StateGraph` with typed `PlanningState`, deterministic conditional routing, checkpointing/resume via `PlanningSession`, and add an optional `LangChainChatAdapter` (`langchain-core` / `langchain-groq`) behind `InferenceProvider` (`mind/inference/adapters.py`).

## Context
Documents to read:
- [docs/adr/0002-langgraph-planning-orchestrator.md](../docs/adr/0002-langgraph-planning-orchestrator.md)
- [docs/open-source-ecosystem/PLANNING_AGENT.md](../docs/open-source-ecosystem/PLANNING_AGENT.md)
- [docs/open-source-ecosystem/IMPLEMENTATION_ROADMAP.md](../docs/open-source-ecosystem/IMPLEMENTATION_ROADMAP.md)

## Dependencies
- `T5-002` (`f90c0b0`) and `T4-003` (`6102ac0`)

## Allowed files
- `backend/pyproject.toml`, `backend/uv.lock`
- `backend/src/mind/inference/langchain_adapter.py`
- `backend/src/mind/planning/orchestrator.py`
- `backend/tests/{unit,integration,contract}/test_langgraph*.py`
- `docs/adr/{0002-langgraph-planning-orchestrator.md,README.md}`
- `tasks/T4-004-langgraph-planning-orchestrator.md`, `tasks/HANDOFF.md`

## Out of scope
- Frontend changes, Neo4j, Redis, vector DBs
- Autonomous LLM-driven control loops

## Implementation steps
1. Add pinned `langgraph`, `langchain-core`, and `langchain-groq` to `backend/pyproject.toml` via `uv add --no-cache`.
2. Implement `LangChainChatAdapter` in `mind/inference/langchain_adapter.py` implementing `InferenceProvider` (usable behind `StaticRouter` without breaking existing `OpenAICompatibleAdapter` or provider-free mode).
3. Refactor `PlanningOrchestrator` (`mind/planning/orchestrator.py`) to build and execute a compiled LangGraph `StateGraph` with typed `PlanningState`, one node per capability + `consolidate_proposal`, conditional failure/skip routing, and PostgreSQL `PlanningSession` checkpointing.
4. Add unit and integration tests verifying LangGraph execution, conditional failure routing, resume, `LangChainChatAdapter`, and existing 49+ tests.

## Acceptance criteria
- [x] `PlanningOrchestrator` executes through a compiled LangGraph `StateGraph` with deterministic routing.
- [x] `LangChainChatAdapter` implements `InferenceProvider` cleanly.
- [x] All existing `T4-003` and `T5-002` tests plus new LangGraph/LangChain tests pass.
- [x] `pytest`, `ruff check`, `ruff format --check`, and `mypy src` pass.

## Completion evidence
Commit, commands run, results, deviations:
- Implemented on `task/T4-004-langgraph-planning-orchestrator` (`ADR-0002` accepted).
- `pytest -v`: 54 passed.
- `ruff format --check`, `ruff check`, `mypy src`: all exited 0 (91 files formatted, 57 source files type-checked).
