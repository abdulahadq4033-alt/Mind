# Mind

Mind is a planning and project-context layer built around a **Project Context Graph**. It provides a single, human-approved source of truth for requirements, architecture components, data entities, API contracts, security controls, decisions (ADRs), and implementation tasks — exposed to both humans (REST / OpenAPI / CLI) and coding agents (MCP).

> [!NOTE]
> Mind is a modular monolith backed by **PostgreSQL 17**. All approved graph state changes go exclusively through **Change Proposals** and **Human Approvals**, creating immutable **Revisions**.

---

## Core Capabilities

- **Project Context Graph & Revisions** (`mind/domain/`, `mind/services/proposals.py`):
  - 10 typed nodes (`requirement`, `component`, `data_entity`, `api_contract`, `auth_rule`, `security_control`, `ui_view`, `infrastructure`, `task`, `decision`) and 5 typed edges (`depends_on`, `implements`, `satisfies`, `constrains`, `secures`).
  - Transactional proposal approval with PostgreSQL `SELECT ... FOR UPDATE` project row locking, stale-revision detection, idempotency keys, and immutable JSONB revision snapshots.
- **NetworkX Graph Intelligence** (`mind/domain/graph_analysis.py`, `mind/services/graph_analysis.py`):
  - Direct vs. transitive impact analysis, upstream/downstream dependencies, shortest dependency paths, cycle detection, task DAG validation, betweenness centrality, and disconnected component detection.
- **Mind Stdio MCP Server** (`mind/mcp/server.py`):
  - Official Python `mcp` SDK (`FastMCP`, stdio transport) exposing 5 tools (`get_project_context`, `get_implementation_task`, `propose_architecture_change`, `check_architecture_impact`, `report_implementation_result`) with project allow-list enforcement and zero approval capability.
- **Planning Agent Harness** (`mind/planning/`, `mind/inference/`):
  - Provider-independent `InferenceProvider` port with `OpenAICompatibleAdapter` (`httpx`, bounded `429` `retry-after`) and `LangChainChatAdapter` (`langchain-core` / `langchain-groq`).
  - Compiled **LangGraph** `StateGraph` orchestrator running 8 deterministic capabilities (`requirements_analysis` through `risk_analysis`) with bounded provenance-tagged context, PostgreSQL `PlanningSession` checkpointing/resume, and **MarkItDown** document ingestion (`/planning/ingest`).
  - Core Mind features continue working with no AI provider configured.
- **Verification & Codebase Intelligence** (`mind/domain/verification.py`, `mind/codebase/`, `backend/tach.toml`):
  - Requirement-to-task traceability, OpenAPI & PostgreSQL schema drift detection, budgeted context packs, **Tach** modular-monolith boundary enforcement, and **Grimp** Python import-graph drift detection.
- **Evaluation Harness** (`backend/evals/`):
  - Versioned module prompts, written rubric (`RUBRIC.md`), 9-case fixed dataset (`cases.json`), harness orchestration evals (`harness_cases.json`), and **DeepEval** `MindProposalMetric` (`deepeval_scorer.py`).

---

## Repository Layout

```text
Mind/
├── AGENTS.md                  # Shared agent instructions & workflow rules
├── GEMINI.md                  # Antigravity-specific guidance
├── docker-compose.yml         # PostgreSQL 17 service (127.0.0.1:5433)
├── .env.example               # Template environment variables (no secrets)
├── backend/
│   ├── pyproject.toml         # Pinned Python 3.12+ dependencies (uv)
│   ├── tach.toml              # Modular-monolith boundary rules
│   ├── alembic.ini            # Alembic configuration
│   ├── migrations/            # Schema migrations (0001..0005)
│   ├── src/mind/              # api, cli, codebase, domain, inference, ingestion, mcp, planning, repositories, services
│   ├── evals/                 # Phase 4 prompts, rubric, fixed eval cases, DeepEval scorer
│   └── tests/                 # unit, integration (PostgreSQL), and contract tests
├── frontend/                  # Next.js 16 (App Router) + React 19 + TypeScript UI
├── docs/                      # Architecture, ADRs, engineering standards, open-source ecosystem
└── tasks/                     # Task specs (T1..T5) and HANDOFF.md
```

---

## Quickstart (Local Development)

### 1. Start Local Supabase (PostgreSQL + Auth)

Copy `.env.example` to `.env`, `backend/.env.example` to `backend/.env`, and `frontend/.env.example` to `frontend/.env.local`, then start the local Supabase stack (requires Docker):

```powershell
supabase start
supabase db reset
supabase gen types typescript --local > frontend/src/lib/database.types.ts
```

Local Supabase services:
- **PostgreSQL**: `postgresql://postgres:postgres@127.0.0.1:54322/postgres`
- **API / Auth**: `http://127.0.0.1:54321` (Google OAuth callback: `http://127.0.0.1:54321/auth/v1/callback`)
- **Studio**: `http://127.0.0.1:54323`

### 2. Google OAuth Setup (Manual Console & Supabase Config)

1. In **Google Cloud Console → APIs & Services → OAuth consent screen**, configure your app and scopes (`openid`, `email`, `profile`).
2. Create an **OAuth Client ID** (**Web application**):
   - Authorized JavaScript origins: `http://localhost:3000` (and your production origin when deployed).
   - Authorized redirect URI: `http://127.0.0.1:54321/auth/v1/callback` for local Supabase (or your hosted Supabase project's callback URL from **Dashboard → Authentication → Providers → Google**).
3. Add `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` to `.env` (keep secret server-side only) and set `enabled = true` under `[auth.external.google]` in `supabase/config.toml` (or enable in Supabase Dashboard for hosted projects).

### 3. Install Backend Dependencies

```powershell
cd backend
uv sync --no-cache
uv run --offline --no-sync alembic upgrade head
```

### 3. Run Services

- **REST API & OpenAPI (`/openapi.json`)**:
  ```powershell
  cd backend
  uv run --offline --no-sync uvicorn mind.api.app:app --reload --host 127.0.0.1 --port 8000
  ```
- **Next.js Frontend (`http://127.0.0.1:3000`)**:
  ```powershell
  cd frontend
  npm ci
  npm run dev
  ```
  Configure `NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:8000` in `frontend/.env.local` (see `frontend/.env.example`).
- **Stdio MCP Server**:
  ```powershell
  cd backend
  uv run --offline --no-sync python -m mind.mcp.server
  ```
- **Human Approval CLI**:
  ```powershell
  cd backend
  uv run --offline --no-sync python -m mind.cli.app proposals list --workspace-id <UUID> --project-id <UUID>
  ```

---

## Verification & Quality Checks

```powershell
cd backend
uv run --offline --no-sync tach check
uv run --offline --no-sync pytest -v
uv run --offline --no-sync ruff check src tests migrations evals
uv run --offline --no-sync ruff format --check src tests migrations evals
uv run --offline --no-sync mypy src
```

To run the Phase 4 evaluation suite against a configured `GROQ_API_KEY` in `backend/.env`:

```powershell
cd backend
uv run --offline --no-sync python -m evals.runner
```

---

## Documentation

- [Documentation Index](docs/README.md)
- [Decision Register (ADRs)](docs/adr/README.md)
- [Open-Source Ecosystem Strategy](docs/open-source-ecosystem/README.md)
- [Local Development Guide](docs/operations/LOCAL_DEVELOPMENT.md)
- [Current Handoff](tasks/HANDOFF.md)
