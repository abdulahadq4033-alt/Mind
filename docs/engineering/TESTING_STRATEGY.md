# Testing strategy

| Level | Tool | Covers |
|---|---|---|
| Unit | Pytest | domain rules, impact traversal |
| Integration | Pytest + real PostgreSQL | repositories, transactions, migrations, workspace isolation |
| Contract | Pytest | REST and MCP schemas and errors |
| Frontend | Vitest | components, stores |
| End to end | Playwright | create, propose, approve (Phase 3) |
| Model evaluation | Fixed example set | Phase 4; kept apart from unit tests |

- Do not substitute SQLite for PostgreSQL.
- Unit and integration tests never call Groq or a local model.
- Each bug fix adds a failing test first.
- All earlier phases' tests keep passing.
- No coverage percentage gate; every acceptance criterion maps to a test or recorded manual check.
