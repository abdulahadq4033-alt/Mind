# Inference architecture (Phase 4, planned)

One interface: `generate(task_type, output_schema, input) -> validated result | typed failure`.

```mermaid
flowchart LR
  R[Static routing table] --> P[Provider adapter] --> S[Schema validation] --> M[Semantic checks] --> O[Change proposal]
  S -->|one repair retry| P
  M -->|fail| F[Visible failure]
```

- Model names, limits and timeouts live in configuration. Do not hardcode them.
- Groq: architecture-level planning. Local: classification, extraction, summaries, after passing a local evaluation set.
- On HTTP 429 honour `retry-after`, with a bounded retry count.
- Never silently downgrade a planning task to the local model. Fail or queue.
- Semantic checks: referenced nodes exist, edge types are legal, no duplicates.
- Record model, prompt version, tokens and latency. Do not log secrets.
- Check current account limits before designing prompt sizes; free tiers are tight and change.
