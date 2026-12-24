# System architecture (planned)

```mermaid
flowchart TB
  UI[React web app] -->|REST| API[FastAPI adapter]
  AG[Antigravity / OpenCode] -->|MCP stdio| MCP[MCP adapter]
  CLI[Human approval CLI, proposed] --> SVC
  API --> SVC[Application services]
  MCP --> SVC
  SVC --> DOM[Domain rules]
  SVC --> REPO[Repositories] --> DB[(PostgreSQL)]
  SVC --> INF[Inference port] --> GROQ[Groq]
  INF --> LOC[Ollama or llama.cpp]
```

- One modular monolith. REST, MCP and CLI are thin adapters over the same services.
- With stdio, the MCP server is a separate local process that imports the service package. It is not a second backend.
- Only repositories issue SQL.
- The database is the source of truth for a user's project graph. The `docs/` folder governs the building of Mind itself; the two are separate.
- Models produce suggestions only.
