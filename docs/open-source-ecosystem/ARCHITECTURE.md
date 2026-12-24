# Ecosystem Integration Architecture

Mind remains a **modular monolith** backed by **PostgreSQL 17** as the single source of truth. Open-source libraries plug into bounded layers without bypassing `ProposalService` or `Revision` immutability.

```mermaid
flowchart TB
  UI["Next.js Frontend (React Flow + ELK.js + Mermaid)"] -->|REST / OpenAPI| API["FastAPI Layer (mind/api)"]
  Agents["External Coding Agents (Antigravity / OpenCode / Serena)"] -->|Stdio MCP| MCP["Mind MCP Server (mind/mcp)"]
  API --> Services["Service Layer (mind/services)"]
  MCP --> Services
  Services --> Planning["Planning Harness (LangGraph + LangChain adapter)"]
  Services --> GraphEngine["Graph Analysis (NetworkX over Node/Edge)"]
  Services --> CodeIntel["Codebase Intelligence (Tree-sitter + Grimp/Tach)"]
  Planning --> Inference["InferencePort (Groq / Local)"]
  Services --> Repos["Repositories (SQLAlchemy 2 + Alembic)"]
  Repos --> PG[(PostgreSQL 17)]
```

## Architectural Boundaries
1. **No second source of truth**: NetworkX builds ephemeral `nx.DiGraph` instances from PostgreSQL `Node`/`Edge` rows (or proposed overlays) per request/analysis.
2. **Proposal-only AI writes**: LangGraph/LangChain workflows produce `ChangeProposal` records (`status='pending'`, `actor='model'`); only human approval mutates approved state.
3. **Provider independence**: LangChain adapters sit *behind* `InferenceProvider` (`mind/inference/port.py`); disabling AI providers leaves all core graph, proposal, MCP, and analysis features operational.
4. **Diagram generation**: Mermaid definitions are generated deterministically from approved graph snapshots or revisions, not hand-drawn disconnected files.
