# 0001: Use Next.js for the Frontend

- **Status:** accepted
- **Date:** 2026-12-24
- **Approved by:** User (2026-12-24)

## Context
Approved decision `A-03` originally specified React with Vite and Freebuff for the initial UI. The frontend is being built by a separate coding agent using a Next.js setup.

## Options considered
1. Keep React + Vite + Freebuff (`A-03` as originally drafted).
2. Switch the frontend framework to Next.js (App Router, TypeScript, Tailwind, shadcn/ui, Zustand, React Flow) while keeping the backend API contract, data model, and client architectural boundaries unchanged.

## Decision
Use **Next.js** (App Router) with TypeScript, Tailwind CSS, shadcn/ui, Zustand, and React Flow for `frontend/`. Remove the Freebuff requirement since the frontend is developed by a dedicated coding agent.

## Consequences
- `frontend/` uses Next.js conventions (`app/` router, `src/` or `app/` structure) instead of Vite (`frontend/src/`).
- Client architectural rules remain unchanged: no business rules or impact logic in the client, no copying server data into Zustand as a second source of truth, and typed API client generated/aligned with FastAPI OpenAPI.
- Testing strategy for frontend remains Vitest (unit/component) and Playwright (end-to-end in Phase 3).

## Affected documents and tasks
- [docs/adr/README.md](README.md) (`A-03`)
- [docs/architecture/FRONTEND_ARCHITECTURE.md](../architecture/FRONTEND_ARCHITECTURE.md)
- [docs/phases/PHASE_3.md](../phases/PHASE_3.md)
