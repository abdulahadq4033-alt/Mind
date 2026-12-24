# T2-002: Mind stdio MCP server

- **Task ID:** T2-002
- **Phase:** Phase 2 (Mind MCP server)
- **Status:** done

## Objective
Add the official Python `mcp` SDK to `backend/pyproject.toml` and implement Mind's stdio MCP server (`backend/src/mind/mcp/`) exposing the 5 tools in [MCP_TOOL_SPECIFICATIONS.md](../docs/mcp/MCP_TOOL_SPECIFICATIONS.md) with project allow-list enforcement, bounded responses, no SQL/business logic in handlers, and no approval capability.

## Context
Documents to read:
- [docs/mcp/MCP_ARCHITECTURE.md](../docs/mcp/MCP_ARCHITECTURE.md)
- [docs/mcp/MCP_TOOL_SPECIFICATIONS.md](../docs/mcp/MCP_TOOL_SPECIFICATIONS.md)
- [docs/mcp/MCP_SECURITY.md](../docs/mcp/MCP_SECURITY.md)
- [docs/phases/PHASE_2.md](../docs/phases/PHASE_2.md)

## Dependencies
- `T2-001` (`c65d475`, impact traversal, implementation reports, approval CLI)

## Allowed files
- `backend/pyproject.toml`, `backend/uv.lock`
- `backend/src/mind/config.py`
- `backend/src/mind/services/{graph.py,proposals.py}`
- `backend/src/mind/mcp/{__init__.py,server.py}`
- `backend/tests/contract/test_mcp_server.py`
- `docs/operations/LOCAL_DEVELOPMENT.md`, `docs/phases/PHASE_2.md`
- `tasks/T2-002-mind-mcp-server.md`, `tasks/HANDOFF.md`

## Out of scope
- HTTP MCP transport (deferred `D-02`)
- `frontend/`, `inference/`

## Implementation steps
1. Add pinned `mcp` SDK to `backend/pyproject.toml` via `uv add --no-cache`.
2. Add `mcp_allowed_project_ids` configuration in `mind/config.py` (allow-list enforced by MCP server).
3. Implement `mind/mcp/server.py` using `FastMCP` (stdio transport, logging to stderr only) with the 5 tools:
   - `get_project_context`
   - `get_implementation_task`
   - `propose_architecture_change`
   - `check_architecture_impact`
   - `report_implementation_result`
4. Add contract tests covering success, all error codes (`VALIDATION_ERROR`, `NOT_FOUND`, `FORBIDDEN_PROJECT`, `STALE_REVISION`, `INVALID_OPERATION`, `IDEMPOTENCY_CONFLICT`, `TASK_BLOCKED`, `INVALID_STATE`), and cross-agent handoff (agent 1 proposes & reports, CLI approves, agent 2 reads approved context).
5. Run `pytest`, `ruff`, `mypy`, update `HANDOFF.md`, commit, and push to GitHub.

## Acceptance criteria
- [x] All 5 MCP tools work and conform to `{ "ok": true, "data": ..., "revision": ... }` and `{ "ok": false, "error": ... }` with `isError`.
- [x] Project allow-list rejects disallowed projects with `FORBIDDEN_PROJECT`.
- [x] No MCP handler contains SQL or business logic; no MCP tool can approve proposals.
- [x] `pytest`, `ruff check`, `ruff format --check`, and `mypy src` pass.

## Tests
Commands and expected result:
- `uv run --offline pytest -v` -> 30 passed
- `uv run --offline ruff check src tests migrations` -> 0 errors
- `uv run --offline ruff format --check src tests migrations` -> 57 files formatted
- `uv run --offline mypy src` -> 0 issues in 37 source files

## Completion evidence
Commit, commands run, results, deviations:
- Implemented on `task/T2-002-mind-mcp-server`; all 30 tests, `ruff`, and `mypy` pass.
