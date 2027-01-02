# Mind

**Mind is an AI-powered software architecture and planning environment that acts as an architect before the coding agent.**

It helps developers understand, design, and maintain software architecture through a structured, human-approved **Project Context Graph** backed by PostgreSQL, and delivers relevant architectural context, dependencies, tasks, and constraints to external coding agents (such as Antigravity, Cursor, Claude Code, and OpenCode) through the **Model Context Protocol (MCP)**.

> [!NOTE]
> Mind is a modular monolith backed by **PostgreSQL 17**. All authoritative graph mutations flow through **Change Proposals** and **Human Approvals**, creating immutable **Revisions**. External coding agents can read context, retrieve hybrid GraphRAG results, propose changes, and report implementation outcomes—they can never silently mutate or auto-approve the authoritative graph.

---

## Quick Start (One-Command Docker Startup)

### Prerequisites
- **Windows 11** with **Docker Desktop** (or Docker Engine + Docker Compose v2 on Linux/macOS)
- **Git**

### 1. Clone and Configure

```powershell
git clone https://github.com/abdulahadq4033-alt/mind-application.git
cd mind-application
copy .env.example .env
```

Before starting, review `.env`:
- **Required defaults**: `MIND_POSTGRES_USER`, `MIND_POSTGRES_PASSWORD`, `MIND_POSTGRES_DB`, and `MIND_MCP_AUTH_TOKEN` already have safe local-development defaults in `.env.example`. **Change `MIND_MCP_AUTH_TOKEN` to a strong random secret** before exposing MCP on a private network (e.g. Tailscale).
- **Optional AI keys**: Add `GROQ_API_KEY` for live Groq LLM planning/extraction, or set `LOCAL_MODEL_URL=http://host.docker.internal:11434/v1` for a local OpenAI-compatible model running on your Windows host. Core Mind features work even with no AI provider configured.

### 2. Build and Start the Complete Application

```powershell
docker compose up --build -d
```

Subsequent startups (after the initial build):

```powershell
docker compose up -d
```

### 3. Open Mind

- **Frontend UI**: `http://127.0.0.1:3000`
- **Backend REST API**: `http://127.0.0.1:8000` (Health: `http://127.0.0.1:8000/health`, OpenAPI Docs: `http://127.0.0.1:8000/docs`)
- **MCP Endpoint (`streamable-http`)**: `http://127.0.0.1:8001/mcp` (requires `Authorization: Bearer <MIND_MCP_AUTH_TOKEN>`)

---

## Features

- **Project Creation & Import**:
  - **Start from scratch**: AI-assisted project planning (`ProjectPlanBuilderService`, `TechStackRecommenderService`) producing overview, requirements, user roles, architecture, database entities, API plan, roadmap, engineering tasks, decisions, risks, and schema-driven workspaces.
  - **Architecture templates**: Versioned local template catalogue (`1.0.0`) with 8 customizable templates (full-stack web, REST API, AI/ML, RAG, microservices, SaaS, e-commerce, mobile backend).
  - **Local codebase & GitHub repository import**: Client-side ZIP/folder analysis (`codebase-import.ts`) and backend repository analysis (`/api/v1/opensource/analyze`).
  - **Visual design import (`design-importer.tsx` / `/api/v1/designs`)**: Imports images (PNG/JPG/WebP), `DESIGN.md`, frontend ZIPs, or website URLs into a normalized `DesignSpec` and graph proposals. *(Produces structured design specs and UI flow graphs rather than full multi-file React source generation.)*
- **Project Context Graph & Revisions**:
  - 10 typed nodes (`requirement`, `component`, `data_entity`, `api_contract`, `auth_rule`, `security_control`, `ui_view`, `infrastructure`, `task`, `decision`) and 5 typed edges (`depends_on`, `implements`, `satisfies`, `constrains`, `secures`).
  - Transactional proposal approval with PostgreSQL `SELECT ... FOR UPDATE` locking, stale-revision detection (`StaleRevisionError`), idempotency keys, and immutable revision snapshots.
- **GraphRAG Hybrid Retrieval**:
  - Combines dense semantic similarity (`SentenceTransformer`), PostgreSQL full-text search (`to_tsvector` / `plainto_tsquery` / `ts_rank_cd` with GIN indexes), Reciprocal Rank Fusion (`k=60`), optional `CrossEncoderReranker`, and bounded typed graph traversal.
- **AI Architecture Planner**:
  - Groq primary (`llama-3.3-70b-versatile`) with local OpenAI-compatible fallback (`LOCAL_MODEL_URL`), plus LangGraph 8-capability orchestration with PostgreSQL checkpointing.
- **Project Knowledge & Document Ingestion**:
  - Uploads PDF, DOCX, Markdown, and TXT files (MarkItDown + binary header checks), redacts secrets, extracts `source_confirmed` vs `ai_inferred` items, computes non-destructive graph impact, and attaches approved summaries into `ContextRegistry`.
- **ML & Code Intelligence**:
  - Tree-sitter AST parsing & incremental SHA-256 repository indexing, NetworkX graph analysis, Dataset/Model registries, and XGBoost/RandomForest defect prediction.
- **Infrastructure Workspace**:
  - 2D topology editor with persisted `position_2d` coordinates, single-point-of-failure analysis, and Docker Compose / Nginx / `.env` template generation.
- **MCP Integration**:
  - Official Python `mcp` SDK (`FastMCP`) supporting `streamable-http` (in Docker) and `stdio` (local subprocess), exposing 29 tools with bearer-token auth and `MCP_ALLOWED_PROJECT_IDS` allow-listing.

---

## Architecture Overview

```mermaid
flowchart LR
    Browser["User Browser<br/>http://127.0.0.1:3000"]

    subgraph Docker["Docker Compose Network (mind_net)"]
        FE["frontend (Next.js 16 standalone)<br/>0.0.0.0:3000"]
        BE["backend (FastAPI + GraphRAG + Planner)<br/>0.0.0.0:8000"]
        MCP["mcp (FastMCP streamable-http)<br/>0.0.0.0:8001/mcp"]
        MIG["migrate (alembic upgrade head)<br/>runs once before backend/mcp"]
        PG["postgres (PostgreSQL 17)<br/>5432 (host 127.0.0.1:5433)"]
    end

    HostLLM["Optional Host LLM<br/>host.docker.internal:11434"]
    Agent["External Coding Agent<br/>(Antigravity on Laptop A or B)"]

    Browser -->|HTTP + Cookie/CSRF| FE
    FE -->|INTERNAL_API_URL=http://backend:8000| BE
    MIG -->|SQL| PG
    BE -->|SQL + FTS| PG
    MCP -->|SQL + GraphRAG| PG
    BE -.->|Optional| HostLLM
    Agent <-->|streamable-http + Bearer Token| MCP
```

---

## Service Descriptions & Ports

| Service | Container | Purpose | Host Port |
|---|---|---|---|
| `postgres` | `mind-postgres` | PostgreSQL 17 database (`mind` + `mind_test`) | `127.0.0.1:5433` (private to host) |
| `migrate` | `mind-migrate` | One-shot `alembic upgrade head` before app startup | None |
| `backend` | `mind-backend` | FastAPI REST API, GraphRAG, AI Planner, Ingestion | `127.0.0.1:8000` |
| `mcp` | `mind-mcp` | FastMCP `streamable-http` server (29 tools) | `${MIND_MCP_BIND_IP:-127.0.0.1}:8001` |
| `frontend` | `mind-frontend` | Next.js 16 standalone web UI + `/api/v1/*` proxy | `0.0.0.0:3000` |

Inside Docker, containers communicate using Compose service names (`postgres:5432`, `http://backend:8000`), while the browser accesses `http://127.0.0.1:3000` (same-origin proxy to `backend`) and `http://127.0.0.1:8000`.

---

## Environment Variable Configuration

Never commit `.env` or real secrets. All values in `.env.example` use placeholders or local-only dev defaults.

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `MIND_POSTGRES_USER` | Yes | `mind` | PostgreSQL username |
| `MIND_POSTGRES_PASSWORD` | Yes | `mind_dev_password` | PostgreSQL password |
| `MIND_POSTGRES_DB` | Yes | `mind` | Primary database name |
| `MIND_POSTGRES_PORT` | No | `5433` | Host port mapped to Postgres `5432` |
| `MIND_BACKEND_PORT` | No | `8000` | Host port for FastAPI |
| `MIND_FRONTEND_PORT` | No | `3000` | Host port for Next.js |
| `ENVIRONMENT` | No | `development` | `development`, `test`, or `production` |
| `ENABLE_DEMO_AUTH` | No | `true` | Enables demo auth outside production |
| `CORS_ORIGINS` | No | `http://localhost:3000,http://127.0.0.1:3000` | Allowed frontend origins |
| `NEXT_PUBLIC_API_URL` | No | `http://127.0.0.1:8000` | Browser-facing backend URL |
| `GROQ_API_KEY` | Optional | `""` | Primary Groq LLM API key |
| `GROQ_MODEL` | No | `llama-3.3-70b-versatile` | Primary Groq model |
| `LOCAL_MODEL_URL` | Optional | `""` | Host OpenAI-compatible URL (e.g. `http://host.docker.internal:11434/v1`) |
| `LOCAL_MODEL_NAME` | No | `llama3.2` | Local fallback model name |
| `MIND_EMBEDDING_MODEL` | No | `sentence-transformers/all-MiniLM-L6-v2` | Dense retrieval embedding model (cached in `mind_models` volume) |
| `MIND_RETRIEVAL_RERANK_ENABLED` | No | `false` | Enable Cross-Encoder reranking |
| `MIND_MCP_BIND_IP` | No | `127.0.0.1` | Host IP to bind port `8001` (set to Tailscale IP for remote MCP) |
| `MIND_MCP_PORT` | No | `8001` | MCP `streamable-http` port |
| `MIND_MCP_AUTH_TOKEN` | **Yes (non-loopback)** | `mind-local-dev-token-change-me` | Bearer token required on `streamable-http` requests |
| `MCP_ALLOWED_PROJECT_IDS` | Recommended | `""` | Comma-separated project UUID allow-list for MCP |
| `GITHUB_TOKEN` | Optional | `""` | Server-side token for private GitHub repo analysis |

---

## Database Persistence & Migrations

- **Persistent Volumes**:
  - `mind_pgdata`: Stores PostgreSQL data across `docker compose down` and restarts.
  - `mind_docs`: Stores uploaded project documents (`/app/data/documents`).
  - `mind_models`: Caches HuggingFace `SentenceTransformer` / `CrossEncoder` weights (`/app/.mind_models`) so models are not re-downloaded on container restart.
- **Automatic Migrations**: The `migrate` service runs `alembic upgrade head` once after `postgres` becomes healthy, and both `backend` and `mcp` wait for `migrate` to exit `0` (`service_completed_successfully`). Subsequent `docker compose up -d` runs execute migrations safely without resetting data.

---

## Groq and Local Model Configuration

- **Groq Primary**: Set `GROQ_API_KEY` in `.env` and run `docker compose up -d`.
- **Local Model on Windows Host**: On Windows Docker Desktop, `localhost` inside a container refers to the container itself. To reach Ollama or LM Studio running on your Windows host, set:
  ```env
  LOCAL_MODEL_URL=http://host.docker.internal:11434/v1
  LOCAL_MODEL_NAME=llama3.2
  ```
  `docker-compose.yml` includes `extra_hosts: ["host.docker.internal:host-gateway"]` on `backend`. If neither Groq nor a local model is reachable, Mind degrades gracefully to deterministic planning and extraction.

---

## GraphRAG Architecture

`ContextRetrievalService` (`backend/src/mind/services/context_retrieval.py`) is shared identically by REST, the AI planner, and MCP:
1. **Project Authorization & Revision Check**: Enforces workspace/project ownership and checks `expected_revision` (`StaleRevisionError` on mismatch).
2. **Dense Semantic Retrieval**: Encodes queries with `EmbeddingService` (`all-MiniLM-L6-v2`) and scores active `Node`s, authorized `ContextAttachment`s, chunked `ProjectDocument`s, and `CodeChunk.embedding`.
3. **Sparse Keyword Retrieval**: Queries PostgreSQL GIN full-text indexes (`0014_retrieval_fulltext_indexes.py`) via `to_tsvector` / `plainto_tsquery` / `ts_rank_cd`.
4. **Reciprocal Rank Fusion (RRF)**: Fuses dense and sparse rankings via `1 / (60 + rank)`.
5. **Bounded Typed Graph Expansion**: Traverses prioritized edges/nodes (`expand_depth` 0–3, `max_nodes`, `max_edges`), excludes `retired` nodes, and computes direct impact via `EDGE_IMPACT_DIRECTION`.
6. **Context Compilation**: Returns a character-budgeted `context_text` package with source citations, relevance breakdown, uncertainty notes, and secret redaction.

---

## MCP Integration & Remote Connection

### Local Antigravity / Client Configuration (`streamable-http` via Docker)

Add to `.agents/mcp_config.json` (or your client's MCP config):

```json
{
  "mcpServers": {
    "mind": {
      "url": "http://127.0.0.1:8001/mcp",
      "headers": {
        "Authorization": "Bearer mind-local-dev-token-change-me"
      }
    }
  }
}
```

### Remote MCP Connection (Two Laptops over Tailscale)

1. **On Laptop A (Mind host)**:
   - Install Tailscale and note your Tailscale IPv4 address (`tailscale ip -4`, e.g. `100.x.y.z`).
   - In `.env`, set:
     ```env
     MIND_MCP_BIND_IP=<LAPTOP_A_TAILSCALE_IP>
     MIND_MCP_AUTH_TOKEN=<STRONG_RANDOM_TOKEN>
     MCP_ALLOWED_PROJECT_IDS=<PROJECT_UUID>
     ```
   - Restart the stack: `docker compose up -d`.
   - PostgreSQL (`127.0.0.1:5433`) and Backend (`127.0.0.1:8000`) remain bound to loopback only.
2. **On Laptop B (Coding agent machine)**:
   - Join the same Tailnet, set `MIND_MCP_AUTH_TOKEN` in Laptop B's environment, and configure `.agents/mcp_config.json`:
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

### Registered MCP Tools (29)
- **Read & Retrieval**: `get_project_context`, `retrieve_project_context`, `get_project_plan`, `get_node_context`, `get_context_attachment`, `search_project_context`, `get_implementation_task`, `check_architecture_impact`, `check_tool_requirements`, `list_node_tools`, `list_infrastructure_components`, `get_infrastructure_blueprint`, `get_infrastructure_dependencies`, `generate_infrastructure_config`, `get_intelligence_summary`, `list_github_integrations`, `get_github_integration`, `get_design_context`, `list_designs`, `get_page_specification`, `get_component_specification`, `get_design_tokens`, `list_design_assets`, `get_design_integration`
- **Propose (Human Approval Required)**: `propose_architecture_change`, `propose_workspace_action`, `request_context_update`
- **Report**: `report_implementation_result`, `report_design_implementation`

---

## Docker Logs, Updating, Shutdown, and Troubleshooting

### Inspect Status and Logs

```powershell
docker compose ps
docker compose logs -f
docker compose logs -f backend
docker compose logs -f mcp
docker compose logs -f frontend
docker compose logs --tail=200 migrate
```

### Updating the Application

```powershell
git pull
docker compose up --build -d
```

### Shutdown

```powershell
# Normal shutdown (preserves database, documents, and model cache volumes)
docker compose down
```

> [!CAUTION]
> **Destructive Reset Only**: Running `docker compose down -v` permanently deletes `mind_pgdata`, `mind_docs`, and `mind_models`, wiping all projects, graph revisions, and cached models. Never run `-v` during normal shutdown.

### Troubleshooting

- **Port conflicts (`3000`, `8000`, `8001`, `5433`)**: Stop any manually running `uvicorn`, `next dev`, or local Postgres processes, or override `MIND_FRONTEND_PORT` / `MIND_BACKEND_PORT` / `MIND_MCP_PORT` / `MIND_POSTGRES_PORT` in `.env`.
- **Docker Desktop not running**: Start Docker Desktop and wait until `docker info` succeeds before running `docker compose up --build -d`.
- **Database health check failures**: Run `docker compose logs postgres`; verify `MIND_POSTGRES_USER` and `MIND_POSTGRES_PASSWORD` match the initialized volume.
- **Failed migrations**: Run `docker compose logs migrate` and `docker exec mind-postgres psql -U mind -d mind -c "SELECT * FROM alembic_version;"`.
- **First GraphRAG query is slow**: On first run, `all-MiniLM-L6-v2` (~90 MB) downloads into the persistent `mind_models` volume; subsequent queries and restarts reuse the cache.
- **Groq API failures**: Verify `GROQ_API_KEY` in `.env` and restart `backend` (`docker compose up -d backend`); Mind falls back to deterministic/local behavior when Groq is unavailable.
- **Local model connectivity**: Ensure Ollama/LM Studio is listening on `0.0.0.0` (not `127.0.0.1` only) and `LOCAL_MODEL_URL=http://host.docker.internal:11434/v1` is set in `.env`.
- **Frontend/backend errors**: Check `docker compose logs frontend backend`; verify `http://127.0.0.1:8000/health` returns `{"status":"ok"}`.
- **MCP `401 Unauthorized`**: Ensure the client sends `Authorization: Bearer <MIND_MCP_AUTH_TOKEN>` matching `.env`.
- **Container restart loops**: Run `docker compose ps -a` and `docker compose logs --tail=100 <service>`.

---

## Optional Development Setup (Without Docker)

```powershell
# 1. Start PostgreSQL only
docker compose up -d --wait postgres

# 2. Backend & Migrations
cd backend
.\.venv\Scripts\python.exe -m alembic upgrade head
.\.venv\Scripts\python.exe -m uvicorn mind.api.app:app --reload --host 127.0.0.1 --port 8000

# 3. Frontend (new terminal)
cd frontend
npm ci
npm run dev

# 4. Tests
cd backend
.\.venv\Scripts\python.exe -m pytest tests/unit -v
.\.venv\Scripts\python.exe -m pytest tests/integration tests/contract -v
```

---

## Known Limitations

- **Visual Design Import (`design-importer.tsx`)**: Produces structured `DesignSpec` records and graph proposals rather than full multi-file React code generation.
- **Remote Two-Laptop MCP**: Verified locally over `streamable-http` with bearer-token auth; cross-laptop Tailscale testing is pending Tailscale setup on Laptop A and Laptop B.
- **Tach Boundary Check**: `tach check` currently reports `src/mind/api/mcp.py -> mind.mcp.server` and pre-existing `src/mind/services/workspace_research.py -> mind.config`.
