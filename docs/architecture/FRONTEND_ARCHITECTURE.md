# Frontend architecture (Phase 3, planned)

Next.js (App Router), React, TypeScript, Tailwind, shadcn/ui, React Flow, Zustand.

```
frontend/
  app/        Next.js App Router pages and layouts
  src/
    api/        typed client generated from OpenAPI (proposed)
    features/   workspaces, projects, graph, requirements, database, proposals
    components/ shared UI
    stores/     Zustand: view state only (selection, filters, layout)
```

- Server data is not copied into Zustand as a second source of truth.
- No business rules or impact logic in the client.
- No mocked data in completed features; handle loading, empty and error states.
- The graph view shows a filtered subgraph, not everything at once.
