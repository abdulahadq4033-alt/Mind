# T4-005: Document Ingestion (MarkItDown) & Evaluation Metrics (DeepEval)

- **Task ID:** T4-005
- **Phase:** Phase 4 / Ecosystem Priority 5
- **Status:** done

## Objective
Integrate **Microsoft MarkItDown** (`microsoft/markitdown`, MIT) for converting project specifications/documents into bounded Markdown context for the Planning Agent, and **DeepEval** (`confident-ai/deepeval`, Apache-2.0, dev/eval only) for structured rubric evaluation in `backend/evals/`.

## Context
Documents to read:
- [docs/open-source-ecosystem/CODEBASE_INTELLIGENCE.md](../docs/open-source-ecosystem/CODEBASE_INTELLIGENCE.md)
- [docs/open-source-ecosystem/EVALUATION_AND_OBSERVABILITY.md](../docs/open-source-ecosystem/EVALUATION_AND_OBSERVABILITY.md)
- [docs/open-source-ecosystem/IMPLEMENTATION_ROADMAP.md](../docs/open-source-ecosystem/IMPLEMENTATION_ROADMAP.md)

## Dependencies
- `T5-003` (`fab8b86`, merged to `main`)

## Allowed files
- `backend/pyproject.toml`, `backend/uv.lock`, `backend/tach.toml`
- `backend/src/mind/ingestion/{__init__.py,converter.py}`
- `backend/src/mind/services/planning_harness.py`
- `backend/src/mind/api/{schemas.py,planning.py}`
- `backend/evals/deepeval_scorer.py`
- `backend/tests/{unit/test_ingestion_and_evals.py,contract/test_planning_ingest_api.py}`
- `tasks/T4-005-ingestion-and-deepeval.md`, `tasks/HANDOFF.md`

## Out of scope
- Vector databases (`A-08` preserved)
- Frontend (`Phase 3`)

## Implementation steps
1. Add pinned `markitdown` (runtime) and `deepeval` (dev/eval) to `backend/pyproject.toml`.
2. Implement `mind/ingestion/converter.py` (`convert_document_to_markdown`) with strict size bounds and `tach.toml` boundary rules.
3. Add `ingest_and_plan` in `PlanningHarnessService` + `POST /api/v1/workspaces/{workspace_id}/projects/{project_id}/planning/ingest`.
4. Add `backend/evals/deepeval_scorer.py` using DeepEval `BaseMetric` / `LLMTestCase` for deterministic rubric scoring.
5. Add unit & contract tests, run `tach check`, `pytest`, `ruff`, `mypy`, commit, and push to GitHub.

## Acceptance criteria
- [x] `MarkItDown` converts uploaded/encoded documents into bounded Markdown and feeds `PlanningHarnessService` to produce a `pending` proposal.
- [x] `deepeval_scorer.py` scores Mind evaluation cases offline using DeepEval `BaseMetric`.
- [x] `tach check`, `pytest`, `ruff check`, `ruff format --check`, and `mypy src` pass.

## Completion evidence
Commit, commands run, results, deviations:
- Implemented on `task/T4-005-ingestion-and-deepeval`.
- `tach check`: All modules validated!
- `pytest -v`: 60 passed.
- `ruff format --check`, `ruff check`, `mypy src`: all exited 0 (100 files formatted, 61 source files type-checked).
