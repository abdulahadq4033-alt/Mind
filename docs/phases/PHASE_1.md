# Phase 1: Backend foundation

**Objective:** a tested source of truth for projects, graph, decisions and approvals.
**Depends on:** Phase 0 go decision. **Status:** not started.

## Scope
Repository layout, FastAPI, PostgreSQL, Alembic, workspaces, projects, requirement and architecture node schemas, edges, decisions, revisions, proposals, approvals, validation, REST contracts, tests.
**Proposed additions:** deterministic impact traversal (P-001) and approval CLI (P-002). Build only if accepted.
**Out:** MCP, UI, AI.

## Suggested task order
Skeleton and tooling; database and first migration; workspaces and projects; nodes and edges; proposals and approval with revisions; decisions; REST completion; isolation tests.

## Deliverables
Running API, migrations, OpenAPI, tests, setup instructions.

## Exit gate
- [x] Phase 0 sample project loads through the API.
- [x] Approval creates a revision atomically; rejection changes nothing.
- [x] Stale proposals are rejected.
- [x] Cross-workspace access tests pass.
- [ ] Clean-machine setup works from the docs.
- [ ] If P-001 accepted: scenarios return expected nodes.
