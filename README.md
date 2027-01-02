# Mind

**Mind is an AI-powered software architecture and planning environment that acts as an architect before the coding agent.**

It helps developers understand, design, and maintain software architecture through a structured, human-approved **Project Context Graph** backed by PostgreSQL, and delivers relevant architectural context, dependencies, tasks, and constraints to external coding agents (such as Antigravity, Cursor, Claude Code, and OpenCode) through the **Model Context Protocol (MCP)**.

> [!NOTE]
> Mind is a modular monolith backed by **PostgreSQL 17**. All authoritative graph mutations flow through **Change Proposals** and **Human Approvals**, creating immutable **Revisions**. External coding agents can read context, retrieve hybrid GraphRAG results, propose changes, and report implementation outcomes—they can never silently mutate or auto-approve the authoritative graph.

---

## Core Capabilities

### Implemented & Verified (Backend / API / Tests)
- **Project Creation & Import**:
  - **Start from scratch**: AI-assisted project planning (`ProjectPlanBuilderService`, `TechStackRecommenderService`) producing overview, requirements, user roles, architecture, database entities, API plan, roadmap, engineering tasks, decisions, risks, and schema-driven workspaces.
  - **Architecture templates**: Versioned local template catalogue (`1.0.0`) with 8 customizable templates (full-stack web, REST API, AI/ML, RAG, microservices, SaaS, e-commerce, mobile backend) converging into the same `PlanningProposal` → approval flow.
  - **Local codebase & GitHub repository import**: Client-side ZIP/folder analysis (`codebase-import.ts`) and backend repository analysis (`/api/v1/opensource/analyze`) feeding into the same workspace and Project Context Graph.
  - **Visual design import (`design-importer.tsx` / `/api/v1/designs`)**: Imports images (PNG/JPG/WebP), `DESIGN.md`, frontend ZIPs, or website URLs into a normalized `DesignSpec` with observed/inferred/proposed markings and graph proposals. *(Note: this produces structured design specs and UI flow graphs rather than full multi-file React code generation.)*
- **Project Context Graph & Revisions** (`mind/domain/`, `mind/services/proposals.py`):
  - 10 typed nodes (`requirement`, `component`, `data_entity`, `api_contract`, `auth_rule`, `security_control`, `ui_view`, `infrastructure`, `task`, `decision`) and 5 typed edges (`depends_on`, `implements`, `satisfies`, `constrains`, `secures`).
  - Transactional proposal approval with PostgreSQL `SELECT ... FOR UPDATE` project row locking, stale-revision detection (`StaleRevisionError`), idempotency keys, and immutable revision snapshots.
- **GraphRAG Hybrid Retrieval** (`mind/services/context_retrieval.py`, `mind/ingestion/chunking.py`):
  - Combines dense semantic similarity (`SentenceTransformer`), PostgreSQL full-text search (`to_tsvector` / `plainto_tsquery` / `ts_rank_cd` with GIN indexes), Reciprocal Rank Fusion (`k=60`), optional `CrossEncoderReranker`, and bounded typed graph traversal.
  - Shared by REST (`POST /api/v1/workspaces/{workspace_id}/projects/{project_id}/context/retrieve`), the AI planner, and MCP (`retrieve_project_context`).
- **AI Architecture Planner** (`mind/planning/`, `mind/inference/`, `mind/services/project_plan_service.py`):
  - Provider-independent `InferenceProvider` port with Groq primary (`llama-3.3-70b-versatile`) and local OpenAI-compatible model fallback (`LOCAL_MODEL_URL`), plus graceful degradation when no AI provider is configured.
  - Compiled **LangGraph** `StateGraph` orchestrator running 8 deterministic capabilities with PostgreSQL `PlanningSession` checkpointing and resume.
- **Project Knowledge & Document Ingestion** (`mind/services/documentation.py`, `mind/ingestion/converter.py`):
  - Uploads PDF, DOCX, Markdown, and TXT files (validated via MarkItDown + binary header checks), redacts detected secrets, extracts `source_confirmed` (deterministic) or `ai_inferred` (LLM) items, computes non-destructive graph impact, and attaches approved summaries into `ContextRegistry`.
- **ML & Code Intelligence** (`mind/intelligence/`):
  - Incremental SHA-256 repository indexing with Tree-sitter AST parsing, NetworkX graph intelligence (impact, shortest paths, cycle detection, centrality), Dataset/Model registries, and XGBoost/RandomForest defect prediction.
- **Infrastructure Workspace** (`mind/services/infrastructure.py`, `infrastructure-workspace.tsx`):
  - 2D topology editor with persisted `position_2d` coordinates, single-point-of-failure analysis, and Docker Compose / Nginx / `.env` template generation.
- **MCP Server** (`mind/mcp/server.py`, `mind/api/mcp.py`):
  - Official Python `mcp` SDK (`FastMCP`) supporting both **local `stdio`** and **remote `streamable-http`** transports, exposing 19 tools with project allow-list enforcement (`MCP_ALLOWED_PROJECT_IDS`), bearer-token verification (`MIND_MCP_AUTH_TOKEN`), and audit logging.

---

## Architecture Overview

```mermaid
flowchart LR
    subgraph Client["Web UI (Laptop A)"]
        UI["Next.js 16 + React 19<br/>127.0.0.1:3000"]
    end

    subgraph Backend["Mind Modular Monolith (Laptop A)"]
        API["FastAPI REST API<br/>127.0.0.1:8000"]
        MCP["FastMCP Server<br/>stdio / streamable-http :8001"]
        RAG["ContextRetrievalService<br/>(Dense + PG FTS + RRF + Graph)"]
        PLAN["AI Planner & LangGraph<br/>(Groq Primary / Local Fallback)"]
        INGEST["Document & Code Ingestion<br/>(MarkItDown / Tree-sitter / ST)"]
    end

    subgraph Storage["PostgreSQL 17 (127.0.0.1:5433)"]
        PG["Typed Nodes & Edges<br/>Revisions, Plans, Documents,<br/>CodeChunks, GIN FTS Indexes"]
    end

    subgraph Agent["External Coding Agent (Laptop A or B)"]
        AG["Antigravity / Cursor / Claude / OpenCode<br/>(Local Repo Access on Agent Machine)"]
    end

    UI -->|HTTP + Cookie/CSRF| API
    API --> RAG
    API --> PLAN
    API --> INGEST
    MCP --> RAG
    MCP --> PG
    RAG --> PG
    PLAN --> RAG
    INGEST --> PG
    AG <-->|MCP stdio or Tailscale streamable-http| MCP
```

---

## Technology Stack

### Backend (`backend/pyproject.toml`)
- **Runtime & Web**: Python `3.12` (`>=3.11,<3.13`), FastAPI `0.115.12`, Uvicorn `0.34.2`, Pydantic `2.11.3`, Pydantic Settings `2.9.1`
- **Database & Migrations**: PostgreSQL 17, SQLAlchemy `2.0.40`, psycopg `3.2.6`, Alembic `1.15.2`
- **Graph, Retrieval & ML**: NetworkX `>=3.4,<4.0`, `sentence-transformers >=6.3.0`, `scikit-learn >=1.9.1`, `xgboost >=3.2.0`, `tree-sitter >=0.27.0`, `tree-sitter-language-pack >=2.4.0`
- **AI Orchestration & Ingestion**: `langgraph >=0.4,<2.0`, `langchain-core >=0.3,<2.0`, `langchain-groq >=0.3,<2.0`, `httpx 0.28.1`, `markitdown >=0.1,<1.0`
- **MCP**: `mcp >=1.9,<2.0` (`FastMCP`)
- **Quality & Evaluation**: `pytest 8.3.5`, `mypy 1.15.0`, `ruff 0.11.6`, `tach >=0.20,<1.0`, `grimp >=3.8,<4.0`, `deepeval >=2.0,<4.0`

### Frontend (`frontend/package.json`)
- **Framework**: Next.js `16.5.3` (App Router), React `19.3.1`, TypeScript `^5.9.3`
- **Styling & Visualization**: Tailwind CSS `4.3.5`, Motion `15.0.3`, `three ^0.188.0`, `react-force-graph-3d ^1.30.0`
- **Auth Integration (Optional)**: `@supabase/ssr ^0.12.7`, `@supabase/supabase-js ^2.121.0`

---

## Installation & Setup (Windows 11 / Local Development)

### Prerequisites
- **Python 3.12** (recommended: `uv` or existing `backend/.venv`)
- **Node.js 20+** and `npm`
- **Docker Desktop** (for PostgreSQL 17 via `docker-compose.yml`) or a local PostgreSQL 17 instance

### 1. Clone the Repository

```powershell
git clone https://github.com/abdulahadq4033-alt/mind-application.git
cd Mind
```

### 2. Configure Environment

```powershell
Copy-Item .env.example .env
```

Edit `.env` as needed (defaults work out-of-the-box for local development with `docker-compose.yml`; add `GROQ_API_KEY` if you want live Groq LLM planning/extraction).

### 3. Start PostgreSQL & Run Migrations

```powershell
docker compose up -d --wait postgres
cd backend
.\.venv\Scripts\python.exe -m alembic upgrade head
```

*(If using `uv`: `uv sync --no-cache` and `uv run --offline --no-sync alembic upgrade head`.)*

### 4. Start the Backend API (`127.0.0.1:8000`)

```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn mind.api.app:app --reload --host 127.0.0.1 --port 8000
```

- Health check: `http://127.0.0.1:8000/health`
- OpenAPI docs: `http://127.0.0.1:8000/docs`

### 5. Start the Frontend (`127.0.0.1:3000`)

```powershell
cd frontend
npm ci
npm run dev
```

Open `http://127.0.0.1:3000` in your browser.

### 6. Start the MCP Server

- **Local stdio** (spawned directly by Antigravity / Cursor / Claude Code):
  ```powershell
  cd backend
  .\.venv\Scripts\python.exe -m mind.mcp.server
  ```
- **Streamable HTTP** (for remote agents over Tailscale/VPN, default port `8001`):
  ```powershell
  cd backend
  $env:MIND_MCP_TRANSPORT = "streamable-http"
  $env:MIND_MCP_HOST = "127.0.0.1"   # Or your Tailscale IP (e.g. 100.x.y.z)
  $env:MIND_MCP_PORT = "8001"
  $env:MIND_MCP_AUTH_TOKEN = "<generate-a-strong-random-token>"
  .\.venv\Scripts\python.exe -m mind.mcp.server --transport streamable-http
  ```

---

## Environment Variables

Never commit `.env` or real secrets. All values below use placeholders.

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `DATABASE_URL` | **Yes** | `postgresql+psycopg://mind:mind_dev_password@127.0.0.1:5433/mind` | Primary PostgreSQL connection string |
| `TEST_DATABASE_URL` | For tests | `postgresql+psycopg://mind:mind_dev_password@127.0.0.1:5433/mind_test` | Isolated test database |
| `ENVIRONMENT` | No | `development` | `development`, `test`, or `production` |
| `ENABLE_DEMO_AUTH` | No | `true` | Enables demo auth outside production |
| `CORS_ORIGINS` | No | `http://localhost:3000,http://127.0.0.1:3000` | Allowed frontend origins |
| `NEXT_PUBLIC_API_URL` | No | `http://127.0.0.1:8000` | Backend base URL for Next.js |
| `GROQ_API_KEY` | Optional | `None` | Primary Groq LLM API key |
| `GROQ_MODEL` | No | `llama-3.3-70b-versatile` | Primary Groq model |
| `LOCAL_MODEL_URL` | Optional | `None` | Local OpenAI-compatible fallback URL (e.g. Ollama) |
| `LOCAL_MODEL_NAME` | No | `llama3.2` | Local fallback model name |
| `MIND_EMBEDDING_MODEL` | No | `sentence-transformers/all-MiniLM-L6-v2` | Dense retrieval embedding model |
| `MIND_RETRIEVAL_RERANK_ENABLED` | No | `false` | Enable Cross-Encoder reranking |
| `MIND_RETRIEVAL_MAX_CONTEXT_CHARS` | No | `8000` | Character budget for compiled retrieval context |
| `MCP_ALLOWED_PROJECT_IDS` | Recommended | `""` | Comma-separated UUID allow-list for MCP |
| `MIND_MCP_TRANSPORT` | No | `stdio` | `stdio` or `streamable-http` |
| `MIND_MCP_HOST` | No | `127.0.0.1` | Bind host for `streamable-http` |
| `MIND_MCP_PORT` | No | `8001` | Bind port for `streamable-http` |
| `MIND_MCP_AUTH_TOKEN` | Required for non-loopback HTTP | `None` | Bearer token required on `streamable-http` when set (mandatory if host is not loopback) |
| `GITHUB_TOKEN` | Optional | `None` | Server-side token for private GitHub repo analysis |

---

## MCP Setup & Available Tools

### Transport Modes
1. **Local `stdio`** (same machine): The coding agent launches `python -m mind.mcp.server` as a subprocess.
2. **Remote `streamable-http`** (two laptops): Run `mind.mcp.server --transport streamable-http` bound to a private network interface (such as **Tailscale** `100.x.y.z:8001`) with `MIND_MCP_AUTH_TOKEN` set. The MCP endpoint path is `/mcp` (e.g. `http://100.x.y.z:8001/mcp`).
   - Do **not** expose PostgreSQL (`5433`) or FastAPI (`8000`) publicly.
   - Non-loopback `streamable-http` binding is refused unless `MIND_MCP_AUTH_TOKEN` is configured.

### Example Client Configuration (`.agents/mcp_config.json`)

**Local (`stdio`):**
```json
{
  "mcpServers": {
    "mind": {
      "command": "C:\\path\\to\\Mind\\backend\\.venv\\Scripts\\python.exe",
      "args": ["-m", "mind.mcp.server"],
      "env": {
        "DATABASE_URL": "postgresql+psycopg://mind:mind_dev_password@127.0.0.1:5433/mind",
        "MCP_ALLOWED_PROJECT_IDS": "<project-uuid>"
      }
    }
  }
}
```

**Remote (`streamable-http` over Tailscale):**
```json
{
  "mcpServers": {
    "mind": {
      "url": "http://<LAPTOP_A_TAILSCALE_IP>:8001/mcp",
      "headers": {
        "Authorization": "Bearer ${MIND_MCP_AUTH_TOKEN}"
      }
    }
  }
}
```

### Registered MCP Tools (19)
- **Read & Retrieval**: `get_project_context`, `retrieve_project_context`, `get_project_plan`, `get_node_context`, `get_context_attachment`, `search_project_context`, `get_implementation_task`, `check_architecture_impact`, `check_tool_requirements`, `list_node_tools`, `list_infrastructure_components`, `get_infrastructure_blueprint`, `get_infrastructure_dependencies`, `generate_infrastructure_config`, `get_intelligence_summary`
- **Propose (Human Approval Required)**: `propose_architecture_change`, `propose_workspace_action`, `request_context_update`
- **Report**: `report_implementation_result`

---

## How GraphRAG Works in Mind

1. **Authorization & Revision Check**: `ContextRetrievalService.retrieve()` verifies workspace/project ownership and checks `expected_revision` (raising `StaleRevisionError` on mismatch).
2. **Dense Semantic Retrieval**: Encodes the query with `EmbeddingService` (`all-MiniLM-L6-v2`) and computes cosine similarity against active graph `Node`s, authorized `ContextAttachment`s (`human_only` excluded for agents), chunked `ProjectDocument`s (excluding rejected proposals), and `CodeChunk.embedding`.
3. **Sparse Keyword Retrieval**: Executes PostgreSQL `to_tsvector` / `plainto_tsquery` / `ts_rank_cd` using GIN indexes (`0014_retrieval_fulltext_indexes.py`), with a deterministic Python fallback for non-PostgreSQL test doubles.
4. **Reciprocal Rank Fusion (RRF)**: Fuses dense and sparse rankings via `1 / (60 + rank)` without relying on incompatible raw score scales.
5. **Optional Reranking**: Applies `CrossEncoderReranker` when enabled (`MIND_RETRIEVAL_RERANK_ENABLED=true`), degrading gracefully to the fused order on failure.
6. **Bounded Typed Graph Expansion**: Performs a prioritized BFS (`expand_depth` 0–3, `max_nodes`, `max_edges`) from top node seeds, excluding `retired` nodes and computing direct impact via `EDGE_IMPACT_DIRECTION`.
7. **Context Compilation**: Builds a character-budgeted `context_text` package with source citations, per-item relevance breakdowns, uncertainty notes, and secret redaction—shared identically by REST, the AI planner (`summarize_retrieval_for_prompt`), and MCP.

---

## Development & Testing

```powershell
cd backend
# Unit tests
.\.venv\Scripts\python.exe -m pytest tests/unit -v

# PostgreSQL integration & contract tests (requires mind-postgres on 127.0.0.1:5433)
.\.venv\Scripts\python.exe -m pytest tests/integration tests/contract -v

# Lint & typecheck
.\.venv\Scripts\python.exe -m ruff check --ignore E501 src tests
.\.venv\Scripts\python.exe -m mypy src/mind/services/context_retrieval.py src/mind/services/documentation.py src/mind/mcp/server.py
```

```powershell
cd frontend
npx tsc --noEmit
npm run build
```

### Known Limitations
- **Visual Design Import (`design-importer.tsx`)**: Produces structured `DesignSpec` records and graph proposals; full multi-file React code generation from screenshots is not yet implemented.
- **Tach Boundary Check**: `tach check` currently reports `src/mind/api/mcp.py -> mind.mcp.server` and `src/mind/services/workspace_research.py -> mind.config`.
- **Browser E2E & Live Model Weights**: Retrieval tests use injected embedding doubles rather than downloading live HuggingFace weights; remote two-laptop MCP testing requires Tailscale/private network setup between Laptop A and Laptop B.

---

## Documentation Index

- [Documentation Index](docs/README.md)
- [Decision Register (ADRs)](docs/adr/README.md)
- [Local Development Guide](docs/operations/LOCAL_DEVELOPMENT.md)
- [Current Handoff](tasks/HANDOFF.md)
