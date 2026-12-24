# Decision register

This is the single place for decision status. New decisions get `NNNN-title.md` from [ADR_TEMPLATE](ADR_TEMPLATE.md). Only the human accepts.

## Approved (stated in the project brief)
| ID | Decision |
|---|---|
| A-01 | Planning and context layer beside coding agents |
| A-02 | Backend: Python 3.11+, FastAPI, Pydantic, SQLAlchemy 2, Alembic, PostgreSQL with JSONB |
| A-03 | Frontend: Next.js (App Router), React, TypeScript, Tailwind, shadcn/ui, Zustand, React Flow (see [0001](0001-nextjs-frontend.md)) |
| A-04 | Groq primary, Ollama or llama.cpp secondary, provider-independent interface |
| A-05 | Own MCP server with official Python SDK, stdio first |
| A-06 | Antigravity primary, OpenCode fallback, shared rules |
| A-07 | Phases 0 to 5 as listed |
| A-08 | No Neo4j, Redis, vector DB or LangGraph without demonstrated need |
| A-09 | Human approval for architecture changes, scope expansion and commits |
| P-001 | Accepted (2026-12-24): Basic impact traversal and report storage in Phase 1/2 |
| P-002 | Accepted (2026-12-24): Minimal human approval CLI before Phase 3 UI |

## Proposed (not approved)
| ID | Proposal | Reason |
|---|---|---|
| P-003 | Node, edge, data model and MCP contracts as drafted | Need review |
| P-004 | All approved-state changes go through proposals | One audit path |
| P-005 | One active agent per branch | Safe handoff |
| 0002 | Adopt LangGraph + LangChain behind Planning Harness ([0002](0002-langgraph-planning-orchestrator.md)) | Amends A-08 for stateful resumable planning workflows |

## Assumptions
Single user, local only; small graphs (hundreds of nodes); Windows with Docker available.

## Unresolved
| ID | Question |
|---|---|
| U-01 | How is the human authenticated on REST and CLI? |
| U-02 | Must core features work with no AI provider? Recommended: yes |
| U-03 | What Phase 0 result counts as a pass? |
| U-04 | Is the library app an acceptable sample? |
| U-05 | Which Antigravity and OpenCode versions are in use, and do they load the rules? |

## Deferred
D-01 VS Code extension. D-02 HTTP MCP transport. D-03 Hosting and multi-user. D-04 Custom model.

**Roadmap note:** the VS Code extension appeared as a phase in an earlier plan but not in this one. It is recorded as deferred; confirm.
