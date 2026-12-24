# Phase 4 Live Evaluation Results

- **Date:** 2026-12-24
- **Provider / Model:** Groq (`GROQ_MODEL=openai/gpt-oss-120b`)
- **Command:** `uv run --offline --no-sync python -m evals.runner`

| Case ID | Module (`TaskType`) | Passed | Tokens | Latency (ms) | Notes |
|---|---|---|---|---|---|
| `eval-req-01` | `requirements` | Yes | 1927 | 953 | Valid `requirement` node |
| `eval-arch-01` | `system_architecture` | Yes | 1988 | 1030 | Valid `component` node |
| `eval-db-01` | `database` | Yes | 1909 | 14031 | Valid `data_entity` node |
| `eval-api-01` | `api` | Yes | 2118 | 14421 | Valid `api_contract` node |
| `eval-sec-01` | `security` | Yes | 2040 | 15093 | Valid `auth_rule` node |
| `eval-ux-01` | `frontend_ux` | Yes | 1931 | 16235 | Valid `ui_view` node |
| `eval-infra-01` | `infrastructure` | Yes | 1798 | 15171 | Valid `infrastructure` node |
| `eval-task-01` | `task_planning` | Yes | 2071 | 13171 | Valid `task` node |
| `eval-val-01` | `validation` | Intermittent (failed in batch, passed in isolated run) | — | — | `validate_node_data` for `decision` (`context`/`choice`/`consequences`) runs after `InferencePipeline.generate`, so missing ADR keys do not trigger the pipeline's 1 repair retry |

## Next Prompt / Schema Improvement
Add a Pydantic validator on `CreateNodeOp` so `validate_node_data` runs during `InferencePipeline.generate`, enabling automatic schema-repair retry for `decision` ADR fields.
