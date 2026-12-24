# Data model (proposed, not migrated)

```mermaid
erDiagram
  WORKSPACE ||--o{ PROJECT : has
  PROJECT ||--o{ NODE : has
  PROJECT ||--o{ EDGE : has
  NODE ||--o{ EDGE : connects
  PROJECT ||--o{ REVISION : has
  PROJECT ||--o{ CHANGE_PROPOSAL : has
  CHANGE_PROPOSAL ||--o| APPROVAL : receives
  NODE ||--o{ IMPLEMENTATION_REPORT : "task nodes"
```

| Table | Key columns |
|---|---|
| workspaces | id, name |
| projects | id, workspace_id, name, current_revision |
| nodes | id, project_id, key, type, title, data JSONB, status, provenance |
| edges | id, project_id, source_id, target_id, type, provenance |
| revisions | id, project_id, number, proposal_id, snapshot JSONB, created_at |
| change_proposals | id, project_id, base_revision, operations JSONB, rationale, status, actor, idempotency_key |
| approvals | id, proposal_id, decision, decided_by, comment, decided_at |
| implementation_reports | id, task_node_id, commit_sha, status, tests JSONB, files JSONB, deviations, idempotency_key |

- UUID primary keys; `(project_id, key)` unique; composite foreign keys stop cross-project edges.
- `decision` nodes hold ADR context, choice and consequences in `data`; each type has its own Pydantic schema.
- Full snapshot per revision is the simplest choice for small graphs; revisit if size demands.
- Proposal status: `pending -> approved | rejected | stale`.
- Task status: `todo -> in_progress -> review -> done`, plus `blocked`. Only a human sets `done`.
