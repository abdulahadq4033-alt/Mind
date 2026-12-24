# Handoff

Last updated: 2026-12-24, by T4-004 completion

| Field | Value |
|---|---|
| Active phase | Open-source ecosystem Priority 1 & 2 complete (NetworkX + LangGraph + LangChain) |
| Active task | none (ready for Priority 3 Frontend / Priority 4 Codebase Intelligence `T5-003`) |
| Last completed task | T4-004 (LangGraph `StateGraph` orchestrator & `LangChainChatAdapter`, `ADR-0002` accepted) |
| Current branch | `task/T4-004-langgraph-planning-orchestrator` |
| Latest commit | `f90c0b0` (`task/T5-002-networkx-graph-intelligence`, pushed to `origin`) |

**Tests passed:** `pytest -v` (54 passed), `ruff check` (0 errors), `ruff format --check` (91 files formatted), `mypy src` (57 source files, 0 issues). **Tests failed:** none.

**Files changed:** `backend/pyproject.toml`, `backend/uv.lock`, `backend/src/mind/inference/langchain_adapter.py`, `backend/src/mind/planning/orchestrator.py`, `backend/tests/unit/test_langchain_adapter.py`, `docs/adr/{0002-langgraph-planning-orchestrator.md,README.md}`, `tasks/T4-004-langgraph-planning-orchestrator.md`, `tasks/HANDOFF.md`.

**Known issues:** `python.exe` on PATH is inaccessible (use `uv`-managed `cpython-3.12.13`); `mind-postgres` uses port `5433` (`MIND_POSTGRES_PORT`); live Groq/Ollama evaluation has not yet been run (requires `GROQ_API_KEY` or `LOCAL_MODEL_URL`).

**Pending decisions:** P-003 to P-005, U-01 to U-05 in [the register](../docs/adr/README.md).

**Exact next step:** merge `task/T4-004-langgraph-planning-orchestrator` into `main` (human approval), then proceed to Priority 4 (`T5-003`: Tach + Grimp codebase intelligence & drift) or Priority 3 (Next.js frontend with React Flow + ELK.js + Mermaid).
