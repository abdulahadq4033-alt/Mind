# Evaluation & Observability

## Current Baseline (`T4-002`, `T4-003`)
- `backend/evals/cases.json` (9 module cases) + `backend/evals/harness_cases.json` (orchestration cases).
- `backend/evals/RUBRIC.md` (schema, semantic, proposal-only, human usefulness).
- `InferenceMetrics` (`model`, `prompt_version`, `input_tokens`, `output_tokens`, `latency_ms`, `repaired`) and `CapabilityExecutionRecord` (`session_id`, `capability`, `status`, `validation_passed`, `context_refs`, `error`).

## Recommended Additions
1. **DeepEval (`confident-ai/deepeval`, Apache-2.0)** — *dev/eval dependency only*:
   - Use for automated rubric scoring (requirement coverage, hallucinated entity detection, consistency) on `backend/evals/` outputs without polluting `backend/tests/`.
2. **Promptfoo (`promptfoo/promptfoo`, MIT)** — *optional CLI*:
   - Compare `v1` vs. `v2` prompt templates across fixed cases before updating `PROMPT_VERSION`.
3. **Structured Observability**:
   - Continue logging structured execution metadata (`session_id`, `capability`, `prompt_version`, `model`, `tokens`, `latency_ms`, `validation_passed`) without secrets or full prompts.
   - OpenTelemetry tracing can be added later if multi-service deployment is introduced (`D-03`).
