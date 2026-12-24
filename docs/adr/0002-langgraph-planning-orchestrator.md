# 0002: Adopt LangGraph and LangChain Behind the Planning Harness

- **Status:** proposed
- **Date:** 2026-12-24
- **Approved by:** pending human review

## Context
Approved decision `A-08` states: *"No Neo4j, Redis, vector DB or LangGraph without demonstrated need."*
In `T4-003`, Mind implemented a sequential `PlanningOrchestrator` with manual `completed_capabilities` checkpointing in `PlanningSession`. As Mind expands to conditional capability routing, validation/repair branches, and resumable multi-step planning workflows, maintaining custom graph-execution control flow duplicates capabilities that LangGraph provides cleanly.

## Options considered
1. Keep the hand-written sequential loop in `mind/planning/orchestrator.py`.
2. Adopt **LangGraph** (`langchain-ai/langgraph`, MIT) for deterministic `StateGraph` orchestration and **LangChain** (`langchain-core` / `langchain-groq`, MIT) as an optional adapter *behind* `InferenceProvider`, while keeping PostgreSQL (`PlanningSession` + `ChangeProposal`) as the sole source of truth and keeping `A-08`'s ban on Neo4j, Redis, and vector databases intact.

## Decision
Proposed: Adopt LangGraph for `PlanningOrchestrator` state-graph execution and `langchain-core`/`langchain-groq` behind `InferenceProvider`, subject to:
- Deterministic node/edge control flow (LLM never controls unrestricted loops).
- All approved state changes continue flowing exclusively through `ProposalService`.
- Core Mind features continue working with zero AI providers configured (`U-02`).

## Consequences
- Adds `langgraph`, `langchain-core`, and `langchain-groq` to `backend/pyproject.toml`.
- Amends `A-08` to allow LangGraph while retaining the ban on Neo4j, Redis, and vector databases.

## Affected documents and tasks
- [docs/adr/README.md](README.md) (`A-08`)
- [docs/open-source-ecosystem/PLANNING_AGENT.md](../open-source-ecosystem/PLANNING_AGENT.md)
- [docs/open-source-ecosystem/IMPLEMENTATION_ROADMAP.md](../open-source-ecosystem/IMPLEMENTATION_ROADMAP.md)
