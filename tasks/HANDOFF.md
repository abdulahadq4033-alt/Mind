# Handoff

Last updated: 2026-12-24, by documentation setup

| Field | Value |
|---|---|
| Active phase | Phase 4 (Planning intelligence — eval harness & prompts ready) |
| Active task | none (ready for Phase 5 verification & context engine) |
| Last completed task | T4-002 (Phase 4 module prompts, rubric, fixed eval dataset, and runner) |
| Current branch | `task/T4-002-phase4-eval-harness` |
| Latest commit | `2d702c7` (`main`, pushed to `origin`) |

**Tests passed:** `pytest -v` (37 passed: 17 unit, 11 PostgreSQL integration, 9 contract), `ruff check` (0 errors), `ruff format --check` (69 files formatted), `mypy src` (45 source files, 0 issues). **Tests failed:** none.

**Files changed:** `backend/src/mind/inference/{prompts.py,pipeline.py}`, `backend/evals/{README.md,RUBRIC.md,cases.json,runner.py}`, `backend/tests/unit/test_eval_runner.py`, `tasks/T4-002-phase4-eval-harness.md`, `tasks/HANDOFF.md`.

**Known issues:** `python.exe` on PATH is inaccessible (use `uv`-managed `cpython-3.12.13`); `mind-postgres` uses port `5433` (`MIND_POSTGRES_PORT`) to avoid colliding with existing local Postgres containers on `5432`/`5434`.

**Pending decisions:** P-003 to P-005, U-01 to U-05 in [the register](../docs/adr/README.md).

**Exact next step:** merge `task/T4-002-phase4-eval-harness` into `main` (human approval) and start **T5-001** (Phase 5: requirement-to-task traceability, OpenAPI & PostgreSQL schema drift detection, and budgeted context packs). Live Groq evaluation can be run anytime with `GROQ_API_KEY` via `uv run python -m evals.runner`.
