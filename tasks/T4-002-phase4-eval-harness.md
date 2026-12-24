# T4-002: Phase 4 evaluation harness, rubric, and prompt templates

- **Task ID:** T4-002
- **Phase:** Phase 4 (Planning intelligence)
- **Status:** done

## Objective
Create the Phase 4 fixed evaluation harness, written scoring rubric, and module prompt templates in `backend/evals/` (kept separate from `backend/tests/` per [TESTING_STRATEGY.md](../docs/engineering/TESTING_STRATEGY.md)), plus offline deterministic verification of the evaluation runner.

## Context
Documents to read:
- [docs/phases/PHASE_4.md](../docs/phases/PHASE_4.md)
- [docs/engineering/TESTING_STRATEGY.md](../docs/engineering/TESTING_STRATEGY.md)
- [docs/architecture/INFERENCE_ARCHITECTURE.md](../docs/architecture/INFERENCE_ARCHITECTURE.md)

## Dependencies
- `T4-001` (`2d702c7`, merged to `main`)

## Allowed files
- `backend/src/mind/inference/{prompts.py,pipeline.py}`
- `backend/evals/{README.md,RUBRIC.md,cases.json,runner.py}`
- `backend/tests/unit/test_eval_runner.py`
- `docs/phases/PHASE_4.md`
- `tasks/T4-002-phase4-eval-harness.md`, `tasks/HANDOFF.md`

## Out of scope
- Live calls to Groq or Ollama in automated test suites
- `frontend/`

## Implementation steps
1. Add versioned module prompt templates (`mind/inference/prompts.py`) for the Phase 4 planning modules (`requirements`, `system_architecture`, `database`, `api`, `security`, `frontend_ux`, `infrastructure`, `task_planning`, `validation`).
2. Add `backend/evals/RUBRIC.md` and `backend/evals/cases.json` with fixed evaluation inputs across the Phase 0 library booking domain.
3. Add `backend/evals/runner.py` that runs each case through `InferencePipeline` + semantic graph validation (`validate_operations_against_graph`) and scores schema validity, semantic validity, and proposal-only safety.
4. Add unit test `backend/tests/unit/test_eval_runner.py` verifying the evaluation runner offline with a deterministic fake provider.

## Acceptance criteria
- [x] All 9 Phase 4 planning modules have versioned prompt templates.
- [x] `backend/evals/RUBRIC.md` and `backend/evals/cases.json` define fixed evaluation inputs and a written rubric, kept separate from `backend/tests/`.
- [x] `pytest`, `ruff check`, `ruff format --check`, and `mypy src` pass.

## Tests
Commands and expected result:
- `uv run --offline --no-sync pytest -v` -> 37 passed
- `uv run --offline --no-sync ruff check src tests migrations evals` -> 0 errors
- `uv run --offline --no-sync ruff format --check src tests migrations evals` -> 69 files formatted
- `uv run --offline --no-sync mypy src` -> 0 issues in 45 source files

## Completion evidence
Commit, commands run, results, deviations:
- Implemented on `task/T4-002-phase4-eval-harness`; all 37 tests, `ruff`, and `mypy` pass.
