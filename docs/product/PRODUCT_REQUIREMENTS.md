# Product requirements

All are planned; none is implemented. Behaviour is detailed in [CORE_FEATURES](CORE_FEATURES.md).

| ID | Requirement | Priority | Phase |
|---|---|---|---|
| FR-01 | Create and manage workspaces and projects | Must | 1 |
| FR-02 | Store requirements, architecture elements, schemas, APIs, auth, security, frontend, infrastructure and tasks as graph nodes | Must | 1 |
| FR-03 | Store typed relationships between nodes | Must | 1 |
| FR-04 | Record architecture decisions and revision history | Must | 1 |
| FR-05 | Change approved state only through a proposal and human approval | Must | 1 |
| FR-06 | Expose approved context and tasks to agents over MCP | Must | 2 |
| FR-07 | Accept implementation reports with evidence | Must | 2 |
| FR-08 | Show what a proposed change affects | Must | 5 (basic version proposed for 1, see P-001) |
| FR-09 | Web interface for viewing, editing and approving | Must | 3 |
| FR-10 | AI-assisted planning that only produces proposals | Should | 4 |
| FR-11 | Detect drift between blueprint and code | Could | 5 |

| ID | Non-functional requirement |
|---|---|
| NFR-01 | Workspace data is isolated in every query |
| NFR-02 | Manual editing and graph queries work with no AI provider (proposed, U-02) |
| NFR-03 | Every change records actor, time and provenance |
| NFR-04 | Runs on one developer laptop |
| NFR-05 | No secrets in the graph, logs or repository |
