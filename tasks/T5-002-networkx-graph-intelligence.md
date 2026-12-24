# T5-002: NetworkX Graph Intelligence

- **Task ID:** T5-002
- **Phase:** Phase 5 / Ecosystem Priority 2
- **Status:** done

## Objective
Integrate `networkx` (BSD-3-Clause) as an in-memory analysis layer over Mind's existing `Node` and `Edge` models (`mind/domain/graph.py`) to provide direct vs. transitive impact analysis, upstream/downstream dependencies, shortest dependency paths, cycle detection, task DAG validation, critical dependency centrality, and disconnected component detection.

## Context
Documents to read:
- [docs/open-source-ecosystem/GRAPH_ENGINE.md](../docs/open-source-ecosystem/GRAPH_ENGINE.md)
- [docs/open-source-ecosystem/IMPLEMENTATION_ROADMAP.md](../docs/open-source-ecosystem/IMPLEMENTATION_ROADMAP.md)
- [docs/architecture/PROJECT_CONTEXT_GRAPH.md](../docs/architecture/PROJECT_CONTEXT_GRAPH.md)

## Dependencies
- `docs/open-source-ecosystem` (`3fc8615`)

## Allowed files
- `backend/pyproject.toml`, `backend/uv.lock`
- `backend/src/mind/domain/graph_analysis.py`
- `backend/src/mind/services/graph_analysis.py`
- `backend/src/mind/api/{app.py,schemas.py,verification.py}`
- `backend/tests/{unit/test_graph_analysis.py,contract/test_graph_analysis_api.py}`
- `tasks/T5-002-networkx-graph-intelligence.md`, `tasks/HANDOFF.md`

## Out of scope
- Replacing PostgreSQL or inventing a second graph data model
- LangGraph/LangChain (`T4-004`)

## Implementation steps
1. Add pinned `networkx` (`>=3.4,<4.0`) to `backend/pyproject.toml` via `uv add --no-cache`.
2. Implement `mind/domain/graph_analysis.py` using `nx.DiGraph` over Mind's `NodeState` + `EDGE_IMPACT_DIRECTION`.
3. Implement `GraphAnalysisService` in `mind/services/graph_analysis.py` (workspace/project-isolated).
4. Add `/analysis/summary` and `/analysis/impact/{node_id}` REST endpoints.
5. Add unit and PostgreSQL contract tests, run `pytest`, `ruff`, `mypy`, commit, and push to GitHub.

## Acceptance criteria
- [x] Direct (`distance == 1`) vs. transitive (`distance >= 2`) impact, upstream/downstream dependencies, and shortest paths work via NetworkX.
- [x] Cycle detection, task DAG validation, centrality ranking, and disconnected component detection work.
- [x] `pytest`, `ruff check`, `ruff format --check`, and `mypy src` pass.

## Completion evidence
Commit, commands run, results, deviations:
- Implemented on `task/T5-002-networkx-graph-intelligence`.
- `pytest -v`: 44 passed (22 unit, 11 PostgreSQL integration, 11 contract).
- `ruff format --check`, `ruff check`, `mypy src`: all exited 0 (78 files formatted, 50 source files type-checked).
