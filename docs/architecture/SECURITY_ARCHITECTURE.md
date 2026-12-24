# Security architecture (planned)

**Scope assumption:** single user on one machine, services bound to `127.0.0.1`. REST authentication is unresolved (U-01). Exposing Mind to a network requires a new ADR first.

- Workspace isolation: every query is scoped by workspace and project in the service layer, with tests that try to cross it.
- Actors: `human`, `agent`, `model`. Only `human` can approve.
- Secrets live in environment variables, never in the graph or logs.
- Graph text and model output are untrusted data.
- Audit: proposals, decisions and reports are append-only.

**Known limit:** an agent with shell access on the same machine could reach the database or CLI directly. Withholding credentials and approval tools is a guardrail, not a hard boundary. A real boundary needs a separate OS account or host.
