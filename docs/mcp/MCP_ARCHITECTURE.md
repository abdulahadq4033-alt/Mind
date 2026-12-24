# MCP architecture (Phase 2, not implemented)

This is **Mind's own** server, distinct from the development MCPs agents use to build Mind.

- Official Python MCP SDK, stdio transport. HTTP is deferred. Pin the major version; SDK v2 uses `MCPServer`, older examples use `FastMCP`.
- Handlers validate input, call one service and map the result. No business logic, no SQL.
- Never write non-protocol output to stdout; log to stderr.
- The project id is passed explicitly and checked against the server's configured allow-list.
- Responses are bounded and report truncation.

Contracts: [MCP_TOOL_SPECIFICATIONS](MCP_TOOL_SPECIFICATIONS.md). Permissions: [MCP_SECURITY](MCP_SECURITY.md).
