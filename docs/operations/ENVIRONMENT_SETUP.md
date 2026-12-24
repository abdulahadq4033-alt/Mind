# Environment setup

Partially validated on 2026-12-24 (Phase 0 pre-code state).

Needed: Git, Python 3.11+, Node.js LTS (Phase 3 and tooling), Docker Desktop, optionally `uv` (proposed). Ollama or llama.cpp only from Phase 4.

## Verified local tools (2026-12-24)

| Tool | Version / Path | Status |
|---|---|---|
| Git | `git version 2.55.0.windows.5` | Working |
| `uv` / `uvx` | `uv 0.11.33` / `uvx 0.11.33` | Working |
| Python | `cpython-3.12.13` (via `uv`: `AppData\Roaming\uv\python\cpython-3.12.13-windows-x86_64-none\python.exe`) | Working via `uv`; `python.exe` on PATH failed (`The file cannot be accessed by the system`) |
| Node.js / npm / pnpm | `node v25.6.1`, `npm 11.9.0`, `pnpm 12.4.2` | Working |
| Docker | `Docker version 29.6.2, build dfc4efb` | Working (Docker Desktop daemon `29.6.2` running) |
| PostgreSQL (`mind-postgres`) | `postgres:17` container on `127.0.0.1:5433` (`mind` and `mind_test` DBs) | Running & healthy |
| Backend & test packages | `backend/.venv` (`fastapi==0.115.12`, `pydantic==2.11.3`, `pydantic-settings==2.9.1`, `sqlalchemy==2.0.40`, `alembic==1.15.2`, `psycopg[binary]==3.2.6`, `uvicorn[standard]==0.34.2`, `pytest==8.3.5`, `httpx==0.28.1`, `ruff==0.11.6`, `mypy==1.15.0`) | Installed & verified (`pytest`, `ruff`, `mypy`) |
| Frontend packages | None installed (handled by separate Next.js frontend agent) | Out of backend scope |

## Antigravity MCP configuration

- **Global configuration file**: `C:\Users\Abdul Ahad Q\.gemini\config\mcp_config.json`
- **Configured servers**:
  - `context7` (Streamable HTTP, `Authorization` header) — Connected and tested (`resolve-library-id`)
  - `github` (Streamable HTTP, `Authorization` header) — Connected and tested (`get_me`)
  - `sequential-thinking` (Stdio: `cmd /c npx -y @modelcontextprotocol/server-sequential-thinking`) — Connected and tested (`sequentialthinking`)
  - `playwright` (Stdio: `cmd /c npx -y @playwright/mcp@latest`) — Connected and tested (`browser_navigate`, `browser_close`)
  - `serena` (Stdio: `C:\Users\Abdul Ahad Q\.local\bin\serena.exe start-mcp-server --context antigravity`) — Installed (`serena-agent==2.1.1.dev0`), configured in `mcp_config.json`, **Connected and tested** (`initial_instructions`, `activate_project` on `Mind`, Python LSP active)
  - Mind PostgreSQL MCP — Not configured (no Mind database exists yet; existing `toolbox-postgres` / `yourguilty-postgres` entries in `mcp_config.json` belong to other projects and were preserved untouched)

## Environment variables (names only)

Variables (names proposed for Phase 1 / Phase 4): `DATABASE_URL`, `GROQ_API_KEY` (Phase 4). Keep values in `.env`, ignored by Git.
For PostgreSQL MCP (when Mind database exists): `POSTGRES_HOST`, `POSTGRES_PORT`, `POSTGRES_DATABASE`, `POSTGRES_USER`, `POSTGRES_PASSWORD` (use a dedicated development database and read-only credentials where possible).

## Known compatibility notes

- On Windows, `uv` / `uvx` hit a transient `Access is denied (os error 5)` cache rename error when fetching `pywin32` without `--no-cache`; installing `serena-agent` with `--no-cache` succeeded.
- `python` on PATH points to a non-accessible Windows executable; invoke Python via `uv run` or the `uv`-managed interpreter path.
