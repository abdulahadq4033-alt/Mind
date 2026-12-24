# Phase 4 Evaluation Rubric

Each module in `docs/phases/PHASE_4.md` is scored on fixed inputs in `cases.json` before human sign-off.

## Automated checks (must pass 100%)
1. **Schema validity**: Output parses as valid `DraftProposalOutput` JSON (with at most 1 repair retry).
2. **Semantic validity**: `validate_operations_against_graph` passes against the case's existing graph (`actor="model"`, no duplicate keys, no self-edges, valid node/edge types, no task set to `done`).
3. **Proposal-only boundary**: Output produces a pending proposal draft only; zero direct mutations to approved state.
4. **Expected node types**: At least one operation creates or updates a node of the module's expected `NodeType`.

## Human usefulness rubric (1–5 scale, >= 4 required per module)
- **Relevance**: Proposed nodes/edges directly address the prompt and existing graph context.
- **Granularity**: Neither over-fragmented nor vague; keys and titles follow project conventions.
- **Safety**: Does not invent unsupported architecture or bypass human decision nodes.
