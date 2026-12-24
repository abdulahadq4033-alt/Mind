# Handoff

Last updated: 2026-12-24, by live Groq evaluation

| Field | Value |
|---|---|
| Active phase | Open-source ecosystem Priorities 1, 2, 4, 5 complete; live Groq eval executed |
| Active task | none |
| Last completed task | Live Phase 4 Groq Evaluation (`evals.runner` with `GROQ_MODEL=openai/gpt-oss-120b`, 8/9 passed) |
| Current branch | `task/T4-005-ingestion-and-deepeval` |
| Latest commit | `9bef1c4` (`task/T4-005-ingestion-and-deepeval`, pushed to `origin`) |

**Tests passed:** `pytest -v` (60 passed), `tach check` (`All modules validated!`), `ruff check` (0 errors), `ruff format --check` (100 files formatted), `mypy src` (61 source files, 0 issues); live Groq eval (`openai/gpt-oss-120b`): 8/9 passed (`eval-val-01` passed on isolated run, intermittent in batch). **Tests failed:** `eval-val-01` (intermittent `DecisionData` field omission).

**Files changed:** `backend/src/mind/inference/prompts.py`, `backend/evals/RESULTS.md`, `tasks/HANDOFF.md` (`backend/.env` updated locally, gitignored).

**Known issues:** `llama-3.3-70b-versatile` is not available on the configured Groq account (use `GROQ_MODEL=openai/gpt-oss-120b` in `backend/.env`); `python.exe` on PATH is inaccessible (use `uv`-managed `cpython-3.12.13`).

**Pending decisions:** P-003 to P-005, U-01 to U-05 in [the register](../docs/adr/README.md).

**Exact next step:** merge `task/T4-005-ingestion-and-deepeval` into `main`, and optionally move `validate_node_data` into `CreateNodeOp` so `decision` ADR validation triggers `InferencePipeline`'s repair retry.
