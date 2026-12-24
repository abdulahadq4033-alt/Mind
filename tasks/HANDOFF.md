# Handoff

Last updated: 2026-12-24, by T4-005 completion

| Field | Value |
|---|---|
| Active phase | Open-source ecosystem Priorities 1, 2, 4, 5 complete (Priority 3 frontend deferred to external tool) |
| Active task | none |
| Last completed task | T4-005 (MarkItDown document ingestion `/planning/ingest` & DeepEval `MindProposalMetric`) |
| Current branch | `task/T4-005-ingestion-and-deepeval` |
| Latest commit | `fab8b86` (`main`, pushed to `origin`) |

**Tests passed:** `pytest -v` (60 passed), `tach check` (`All modules validated!`), `ruff check` (0 errors), `ruff format --check` (100 files formatted), `mypy src` (61 source files, 0 issues). **Tests failed:** none.

**Files changed:** `backend/pyproject.toml`, `backend/uv.lock`, `backend/tach.toml`, `backend/src/mind/ingestion/{__init__.py,converter.py}`, `backend/src/mind/services/planning_harness.py`, `backend/src/mind/api/{schemas.py,planning.py}`, `backend/evals/deepeval_scorer.py`, `backend/tests/{unit/test_ingestion_and_evals.py,contract/test_planning_ingest_api.py}`, `tasks/T4-005-ingestion-and-deepeval.md`, `tasks/HANDOFF.md`.

**Known issues:** `python.exe` on PATH is inaccessible (use `uv`-managed `cpython-3.12.13`); `mind-postgres` uses port `5433` (`MIND_POSTGRES_PORT`); live Groq/Ollama evaluation has not yet been run (requires `GROQ_API_KEY` or `LOCAL_MODEL_URL`).

**Pending decisions:** P-003 to P-005, U-01 to U-05 in [the register](../docs/adr/README.md).

**Exact next step:** merge `task/T4-005-ingestion-and-deepeval` into `main` when ready; run live Phase 4 evals with `GROQ_API_KEY` set, and connect your external Next.js frontend to `/openapi.json`.
