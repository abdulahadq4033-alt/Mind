# Staged Implementation Roadmap

## Priority Order

| Priority | Task ID | Scope | Dependencies | New Packages | ADR Needed |
|---|---|---|---|---|---|
| **P1** | **T4-004** | **NetworkX Graph Intelligence** (or LangGraph — see note below) | `T5-001` | `networkx` | No (`A-08` untouched) |
| **P1** | **T4-005** | **LangGraph + LangChain Planning Orchestrator** | `T4-003` | `langgraph`, `langchain-core`, `langchain-groq` | Yes (amend `A-08`) |
| **P3** | **T3-001+** | **Next.js Frontend: React Flow + ELK.js + Mermaid** (external frontend agent) | Phase 1/5 OpenAPI | `@xyflow/react`, `elkjs`, `mermaid` | No (`ADR-0001`) |
| **P4** | **T5-002** | **Codebase Intelligence: Tach + Grimp / Tree-sitter Drift** | `T5-001` | `tach`, `grimp` (then `tree-sitter`) | No |
| **P5** | **T4-006** | **Document Ingestion (`markitdown`) & Eval (`deepeval`)** | `T4-003` | `markitdown`, `deepeval` (eval group) | No |

> [!NOTE]
> **Ordering note:** Under `AGENTS.md`, `A-08` explicitly prohibits LangGraph until an ADR is accepted. Therefore, **NetworkX Graph Intelligence** (`T5-002` / `GE-001`) can be implemented immediately with zero ADR conflict, while **LangGraph + LangChain** (`T4-004`) is ready for implementation as soon as you accept the proposed ADR (`docs/adr/0002-langgraph-planning-orchestrator.md`).

---

## First Implementation Task: NetworkX Graph Intelligence (`T5-002`)

- **Objective**: Replace/augment ad-hoc graph traversals with a NetworkX-backed `GraphAnalysisService` operating over Mind's existing `Node` and `Edge` models (`mind/domain/graph.py`), exposing cycle detection, direct vs. transitive impact, upstream/downstream dependencies, shortest dependency paths, critical node ranking, and disconnected component detection.
- **Exact files affected**:
  - `backend/pyproject.toml`, `backend/uv.lock`
  - `backend/src/mind/domain/graph_analysis.py` (new)
  - `backend/src/mind/services/graph_analysis.py` (new)
  - `backend/src/mind/api/{app.py,schemas.py,verification.py}`
  - `backend/tests/{unit/test_graph_analysis.py,contract/test_graph_analysis_api.py}`
- **New dependencies**: `networkx` (BSD-3-Clause, pinned in `backend/pyproject.toml`).
- **Database changes**: None (reads existing `nodes` and `edges` tables).
- **API changes**:
  - `GET /api/v1/workspaces/{workspace_id}/projects/{project_id}/analysis/summary` (cycles, orphan/disconnected components, top critical nodes)
  - `GET /api/v1/workspaces/{workspace_id}/projects/{project_id}/analysis/impact/{node_id}` (direct vs. transitive affected nodes, paths, upstream/downstream)
- **Tests required**: Unit tests for cycles, DAG validation on tasks, direct vs. transitive impact, shortest paths, centrality, disconnected components; contract tests against PostgreSQL `mind_test` + cross-workspace isolation.
- **Acceptance criteria**: All NetworkX analyses run deterministically over `mind_test`, existing 49 tests pass, `ruff` & `mypy` pass.
- **Risks & rollback**: Risk is minimal (additive module, no DB migration); rollback by reverting the task branch/commit.

---

## Alternative First Task (If ADR-0002 Approved): LangGraph Orchestrator (`T4-004`)
- **Objective**: Port `PlanningOrchestrator` (`mind/planning/orchestrator.py`) onto a compiled LangGraph `StateGraph` with typed `PlanningState`, conditional routing, and `LangChainChatAdapter` behind `InferenceProvider`.
- **New dependencies**: `langgraph`, `langchain-core`, `langchain-groq` (MIT).
- **Database changes**: None (`PlanningSession` table already exists from `0002_planning_sessions`).
- **Requires**: Human acceptance of proposed `docs/adr/0002-langgraph-planning-orchestrator.md`.
