# Phase 4 Evaluation Harness

Kept separate from unit/integration tests per [TESTING_STRATEGY.md](../../docs/engineering/TESTING_STRATEGY.md).

- [RUBRIC.md](RUBRIC.md): scoring criteria and module gate checklist.
- [cases.json](cases.json): fixed evaluation inputs covering all 9 Phase 4 planning modules.
- [runner.py](runner.py): runs evaluation cases through `InferencePipeline` and `validate_operations_against_graph`.

## Run against configured provider (live)

```powershell
cd backend
uv run --offline --no-sync python -m evals.runner
```
