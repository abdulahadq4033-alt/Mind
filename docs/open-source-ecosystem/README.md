# Mind Open-Source Ecosystem Strategy

This directory defines how Mind integrates mature open-source projects to expand its capabilities without sacrificing its modular-monolith architecture, PostgreSQL source of truth, or human-controlled approval model.

## Core Principles
1. **Capabilities over library count**: Only integrate repositories that add concrete capability (stateful orchestration, graph algorithms, interactive visualization, codebase intelligence, or evaluation).
2. **PostgreSQL stays authoritative**: Analysis engines (NetworkX), orchestrators (LangGraph), and UIs (React Flow) operate over Mind's approved graph and proposal/revision model — never as a second source of truth.
3. **Provider independence**: Core Mind features continue to work with zero AI providers configured (`U-02`).
4. **Phased adoption**: Prioritized by dependency order and gated by ADRs where approved decisions (such as `A-08`) are affected.

## Documents
1. [REPOSITORY_AUDIT.md](REPOSITORY_AUDIT.md) — current installed libraries, actual imports, and gaps.
2. [INTEGRATION_CATALOG.md](INTEGRATION_CATALOG.md) — evaluated repositories, licenses, benefits, risks, and status.
3. [ARCHITECTURE.md](ARCHITECTURE.md) — how selected libraries fit into Mind's modular monolith.
4. [PLANNING_AGENT.md](PLANNING_AGENT.md) — LangChain & LangGraph integration design.
5. [GRAPH_ENGINE.md](GRAPH_ENGINE.md) — NetworkX graph-analysis design.
6. [GRAPH_VISUALIZATION.md](GRAPH_VISUALIZATION.md) — React Flow, ELK.js, and Mermaid rendering architecture.
7. [CODEBASE_INTELLIGENCE.md](CODEBASE_INTELLIGENCE.md) — Tree-sitter, Serena, SCIP, Grimp/Tach, and architecture drift.
8. [EVALUATION_AND_OBSERVABILITY.md](EVALUATION_AND_OBSERVABILITY.md) — evaluation frameworks and observability.
9. [IMPLEMENTATION_ROADMAP.md](IMPLEMENTATION_ROADMAP.md) — staged tasks, dependencies, and the first implementation task.
