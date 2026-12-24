# MCP tool specifications (proposed contracts, not implemented)

## Common
Success: `{ "ok": true, "data": {...}, "revision": int }`
Error: `{ "ok": false, "error": { "code": str, "message": str, "details": {} } }` with the MCP `isError` flag.

Common codes: `VALIDATION_ERROR`, `NOT_FOUND`, `FORBIDDEN_PROJECT`, `INTERNAL_ERROR`. Unknown input fields are rejected. All ids are UUIDs.

`Operation` = `{ op: add_node|update_node|retire_node|add_edge|remove_edge, target_id?, payload? }`. `add_*` needs `payload`; the others need `target_id`; `update_node` needs both.

## 1. get_project_context
- **Purpose:** approved context for a project or part of it.
- **Input:** `{ project_id, node_ids?: [id] (max 20), depth?: 0-3 = 1, max_nodes?: 1-200 = 50 }`
- **Output:** `{ project, nodes[], edges[], truncated: bool }`
- **Validation:** nodes belong to the project. Without `node_ids`, return a summary and top-level components.
- **Permissions / access:** allowed project; read-only.
- **Errors:** common codes.
- **Approval:** none. Pending proposals are never returned as approved context.

## 2. get_implementation_task
- **Purpose:** one approved task with dependencies and acceptance criteria.
- **Input:** `{ project_id, task_id? }` (omitted: next `todo` task whose dependencies are done)
- **Output:** `{ task | null, dependencies[], context_node_ids[], acceptance_criteria[], allowed_paths[] }`
- **Validation:** node type is `task`.
- **Permissions / access:** read-only; does not claim or change status.
- **Errors:** common, `TASK_BLOCKED`.
- **Approval:** task must already be approved.

## 3. propose_architecture_change
- **Purpose:** submit a change for human decision.
- **Input:** `{ project_id, base_revision, rationale (1-2000 chars), operations: Operation[1..50], idempotency_key }`
- **Output:** `{ proposal_id, status: "pending", impact: ImpactItem[] }`
- **Validation:** base revision is current; operations are valid together.
- **Permissions / access:** writes a proposal only; the graph is unchanged.
- **Errors:** common, `STALE_REVISION`, `INVALID_OPERATION`, `IDEMPOTENCY_CONFLICT`.
- **Approval:** required, outside MCP.

## 4. check_architecture_impact
- **Purpose:** preview what a change affects.
- **Input:** `{ project_id, base_revision, node_ids?: [id], operations?: Operation[] }` (exactly one of the last two)
- **Output:** `{ affected: [{ node_id, distance, path[] }], truncated: bool }`
- **Validation:** as above; depth limit 5.
- **Permissions / access:** read-only.
- **Errors:** common, `STALE_REVISION`, `INVALID_OPERATION`.
- **Approval:** none.
- **Phase:** depends on P-001.

## 5. report_implementation_result
- **Purpose:** record what an agent did.
- **Input:** `{ project_id, task_id, idempotency_key, outcome: completed|partial|blocked, commit_sha?, files_changed[], tests: [{command, result: passed|failed|not_run, summary?}], deviations?: str, notes?: str }`
- **Output:** `{ report_id, task_status }`
- **Validation:** task exists; `completed` needs at least one test entry.
- **Permissions / access:** writes a report; may move the task to `review` or `blocked`, never `done`.
- **Errors:** common, `INVALID_STATE`, `IDEMPOTENCY_CONFLICT`.
- **Approval:** human marks `done`. A deviation that changes architecture needs a separate proposal.
