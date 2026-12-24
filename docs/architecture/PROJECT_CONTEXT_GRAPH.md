# Project Context Graph (proposed design)

## Node types
`requirement`, `component`, `data_entity`, `api_contract`, `auth_rule`, `security_control`, `ui_view`, `infrastructure`, `task`, `decision`

## Edge types
Read as "source TYPE target". The **impact direction** says which end is affected when the other changes.

| Edge | Example | A change to | affects |
|---|---|---|---|
| `depends_on` | API depends_on entity | target | source |
| `implements` | task implements API | target | source |
| `satisfies` | component satisfies requirement | target | source |
| `constrains` | decision constrains component | source | target |
| `secures` | control secures API | target | source |

## Rules
- Both ends belong to the same project; no self-edges or duplicates.
- Cycles are allowed (except task `depends_on`); traversal keeps a visited set and a depth limit.
- Removed nodes are retired, not deleted.
- Every node and edge has provenance: `human`, `model` or `imported`.
- Task-to-task `depends_on` gives execution order.

## Impact analysis
Breadth-first traversal following the impact direction. Output: affected node, distance, path. No model is involved. It reports what may need review, not what is certainly broken.
