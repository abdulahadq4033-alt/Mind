# Phase 2: Mind MCP server

**Objective:** both agents use approved context from Mind.
**Depends on:** Phase 1. **Status:** not started.

## Scope
The five tools in [MCP_TOOL_SPECIFICATIONS](../mcp/MCP_TOOL_SPECIFICATIONS.md), stdio, agent connection.
`check_architecture_impact` and impact in proposals need traversal, which the original roadmap places in Phase 5. This requires P-001. Human approval before the UI exists requires P-002.

## Deliverables
MCP server, contract tests, connection notes for both agents.

## Exit gate
- [ ] Contract tests cover success and each error.
- [ ] No MCP handler contains SQL or business rules.
- [ ] No tool can approve.
- [ ] One agent finishes a task the other started.
