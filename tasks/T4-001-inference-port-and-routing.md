# T4-001: Provider-independent inference port, routing, and Groq/local adapters

- **Task ID:** T4-001
- **Phase:** Phase 4 (Planning intelligence — Phase 3 frontend handled by separate agent)
- **Status:** done

## Objective
Implement the provider-independent inference layer in `backend/src/mind/inference/` matching [INFERENCE_ARCHITECTURE.md](../docs/architecture/INFERENCE_ARCHITECTURE.md): `generate(task_type, output_schema, input) -> validated result | typed failure`, static routing table, Groq + local (Ollama/llama.cpp OpenAI-compatible) HTTP adapters using `httpx`, schema validation with one repair retry, semantic checks against the project graph, rate-limit (`429` + `retry-after`) handling, and metrics logging without secrets.

## Context
Documents to read:
- [docs/architecture/INFERENCE_ARCHITECTURE.md](../docs/architecture/INFERENCE_ARCHITECTURE.md)
- [docs/phases/PHASE_4.md](../docs/phases/PHASE_4.md)
- [docs/adr/README.md](../docs/adr/README.md) (`A-04`, `U-02`)

## Dependencies
- `T2-002` (`e7c2b4d`, merged to `main`, tagged `phase-2`)
- `httpx` (already installed in `backend/pyproject.toml` dev; promote to main dependencies if used at runtime)

## Allowed files
- `backend/pyproject.toml`, `backend/uv.lock`
- `backend/src/mind/config.py`
- `backend/src/mind/domain/errors.py`
- `backend/src/mind/inference/{__init__.py,port.py,routing.py,adapters.py,pipeline.py}`
- `backend/src/mind/services/planning.py`
- `backend/src/mind/api/{app.py,schemas.py,planning.py}`
- `backend/tests/{unit,integration,contract}/**`
- `tasks/T4-001-inference-port-and-routing.md`, `tasks/HANDOFF.md`

## Out of scope
- Real network calls to Groq/Ollama in unit/integration tests (all tests use mocked `httpx` transports per `TESTING_STRATEGY.md`)
- `frontend/` (handled by separate Next.js agent)

## Implementation steps
1. Promote `httpx==0.28.1` to runtime dependencies in `backend/pyproject.toml` and add inference settings (`GROQ_API_KEY`, `GROQ_MODEL`, `LOCAL_MODEL_URL`, `LOCAL_MODEL_NAME`, timeouts, retry bounds) to `mind/config.py`.
2. Define `InferenceProvider` protocol, `InferenceMetadata` (model, prompt_version, tokens, latency_ms), and `StaticRouter` (never silently downgrading planning tasks to local model) in `mind/inference/`.
3. Implement `GroqAdapter` and `LocalOpenAIAdapter` over `httpx` with timeouts and bounded `429` + `retry-after` handling.
4. Implement `InferencePipeline.generate(task_type, output_schema, input_data)` with Pydantic schema validation (one repair retry) and semantic checks (`validate_operations_against_graph`) before drafting a `pending` `ChangeProposal` via `ProposalService` (never writing approved state).
5. Add `POST /api/v1/workspaces/{workspace_id}/projects/{project_id}/planning/draft` endpoint + unit/contract tests covering schema repair retry, `429` retry-after, no silent downgrade, semantic failure, and core features working with no provider (`U-02`).

## Acceptance criteria
- [x] `generate()` validates output against `output_schema` with at most one repair retry.
- [x] HTTP `429` honours `retry-after` with bounded retries; planning tasks never silently downgrade to local model.
- [x] Semantic checks reject invalid node/edge references before creating a `pending` proposal.
- [x] Core Mind features work with no `GROQ_API_KEY` configured (`U-02`).
- [x] `pytest`, `ruff check`, `ruff format --check`, and `mypy src` pass.

## Tests
Commands and expected result:
- `uv run --offline --no-sync pytest -v` -> 35 passed (15 unit, 11 PostgreSQL integration, 9 contract; zero live provider calls)
- `uv run --offline --no-sync ruff check src tests migrations` -> 0 errors
- `uv run --offline --no-sync ruff format --check src tests migrations` -> 66 files formatted
- `uv run --offline --no-sync mypy src` -> 0 issues in 44 source files

## Completion evidence
Commit, commands run, results, deviations:
- Implemented on `task/T4-001-inference-port-and-routing`; all 35 tests, `ruff`, and `mypy` pass.
