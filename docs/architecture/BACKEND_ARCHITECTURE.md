# Backend architecture (planned)

```
backend/
  src/mind/
    domain/        pure rules: node types, transitions, impact traversal
    services/      use cases, transactions, authorisation
    repositories/  SQLAlchemy only
    api/           FastAPI routers and request/response schemas
    mcp/           Phase 2
    cli/           approval commands (proposed, P-002)
    inference/     Phase 4
  migrations/
  tests/{unit,integration,contract}
```

Dependency direction: `api|mcp|cli -> services -> domain`. `services` use repository and inference interfaces. `domain` imports no FastAPI, SQLAlchemy or provider SDK.

- One service operation is one transaction.
- Approval locks the project row, checks the base revision, applies operations and writes the revision atomically.
- Pydantic validates at the boundaries; database constraints protect integrity.
- Create a folder only when its phase starts.
