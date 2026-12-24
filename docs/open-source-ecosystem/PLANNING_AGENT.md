# Planning Agent Integration Design (LangChain & LangGraph)

## Current Foundation (`T4-001`, `T4-002`, `T4-003`)
- `mind/inference/`: `InferenceProvider` protocol, `StaticRouter`, `OpenAICompatibleAdapter` (`httpx`), `InferencePipeline` (1 schema repair retry).
- `mind/planning/`: 8 typed capabilities (`CAPABILITY_REGISTRY`), bounded `assemble_bounded_context`, sequential `PlanningOrchestrator`, and `PlanningSession` PostgreSQL checkpointing.

## Proposed LangGraph Integration (Requires ADR amending `A-08`)
Replace the manual `for cap in selected_capabilities` loop in `PlanningOrchestrator` with a compiled **LangGraph `StateGraph`** while keeping `PlanningSession` as the authoritative PostgreSQL record:
- **Typed Graph State (`PlanningState`)**: `session_id`, `project_id`, `objective`, `base_revision`, `selected_capabilities`, `completed_capabilities`, `working_nodes`, `working_edges`, `draft_operations`, `execution_log`, `error`.
- **Deterministic Nodes**: One LangGraph node per capability (`requirements_analysis`, `feature_decomposition`, `architecture_design`, `database_design`, `api_design`, `auth_security_planning`, `implementation_planning`, `risk_analysis`) plus `consolidate_proposal`.
- **Conditional Edges**:
  - Route to the next capability in `selected_capabilities` when `validation_passed=True`.
  - Route to `END` with `status='failed'` and inspectable error on provider/validation failure.
  - Skip capabilities not in `selected_capabilities`.
- **Checkpointing & Resume**: Map LangGraph checkpoints to `PlanningSession` (or `langgraph-checkpoint-postgres` sharing Mind's PostgreSQL) so failed or interrupted sessions resume from the exact failed node.
- **Human-in-the-loop**: Graph terminates by creating a `pending` `ChangeProposal` via `ProposalService`; human approval happens through Mind's existing REST/CLI/UI approval flow.

## Proposed LangChain Integration
- Keep `InferenceProvider` (`mind/inference/port.py`) as Mind's stable internal port.
- Add an optional `LangChainChatAdapter` implementing `InferenceProvider` using `langchain-core` (`with_structured_output` / `ChatPromptTemplate`) and `langchain-groq` / `langchain-openai` (for local OpenAI-compatible endpoints) where structured tool-calling improves schema compliance over raw JSON mode.
- Retain `OpenAICompatibleAdapter` as a zero-framework fallback.
