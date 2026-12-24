# Repository Audit (2026-12-24)

## 1. Installed & Actually Used Dependencies (`backend/pyproject.toml`)

| Package | Version | Actually Imported In | Purpose |
|---|---|---|---|
| `fastapi` | `0.115.12` | `mind/api/*.py` | REST API, OpenAPI schema, exception handlers |
| `pydantic` | `2.11.3` | `mind/domain/*.py`, `mind/api/schemas.py`, `mind/planning/*.py`, `mind/services/planning.py` | Domain & API schema validation |
| `pydantic-settings` | `2.9.1` | `mind/config.py` | Environment configuration validation |
| `sqlalchemy` | `2.0.40` | `mind/repositories/*.py`, `mind/services/verification.py` | ORM models, `FOR UPDATE` locking, schema inspection |
| `alembic` | `1.15.2` | `backend/migrations/env.py`, tests | PostgreSQL schema migrations (`0001`, `0002`) |
| `psycopg[binary]` | `3.2.6` | SQLAlchemy PostgreSQL driver | PostgreSQL 17 connectivity |
| `uvicorn[standard]` | `0.34.2` | CLI runtime | ASGI server |
| `mcp` | `1.30.0` (`>=1.9,<2.0`) | `mind/mcp/server.py`, `tests/contract/test_mcp_server.py` | Mind's stdio MCP server (5 tools) |
| `httpx` | `0.28.1` | `mind/inference/adapters.py`, tests | Groq & local OpenAI-compatible HTTP calls |
| `pytest` / `ruff` / `mypy` | dev | `backend/tests/**` | 49 passing tests, lint/format, strict typing |

## 2. Current Implementation Status vs. Proposed Capabilities
- **Frontend (`frontend/`)**: Does not exist yet in this repo; being built externally with Next.js (`ADR-0001`).
- **Planning Agent (`mind/inference/` & `mind/planning/`)**:
  - Working: `InferenceProvider` port, `StaticRouter`, `OpenAICompatibleAdapter` (with `429` `retry-after`), `InferencePipeline` (1 repair retry), `PlanningSession` persistence, 8-capability sequential `PlanningOrchestrator`, bounded context assembly, and `backend/evals/`.
  - Missing / Opportunity: LangGraph state-graph checkpointing & conditional routing; LangChain structured output/prompt adapters behind `InferenceProvider`; live evaluation against Groq.
- **Graph Engine (`mind/domain/impact.py`, `mind/domain/verification.py`)**:
  - Working: Hand-written BFS impact traversal (`compute_impact`), requirement-to-task traceability, OpenAPI & PostgreSQL schema drift, budgeted context packs.
  - Missing / Opportunity: Cycle detection, critical-path / centrality analysis, disconnected component detection, shortest dependency paths, and rich upstream/downstream subgraph extraction via NetworkX.
- **Codebase Intelligence**:
  - Working: OpenAPI + PostgreSQL table/column drift only; Serena MCP configured for agent dev use.
  - Missing / Opportunity: AST/symbol extraction (Tree-sitter), Python module boundary enforcement (Tach/Grimp), SCIP cross-repo indexing.
- **Evaluation & Observability**:
  - Working: `backend/evals/cases.json`, `harness_cases.json`, `RUBRIC.md`, `InferenceMetrics` logging.
  - Missing / Opportunity: Regression comparison across prompt versions, structured OpenTelemetry/Phoenix or DeepEval/Ragas metrics where justified.
