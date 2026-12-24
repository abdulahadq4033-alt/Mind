# Phase 5: Verification and context engine

**Objective:** keep blueprint and implementation aligned.
**Depends on:** Phase 4 by order; technically mostly on Phases 1 and 2. **Status:** not started.

## Scope
Traceability, dependency tracking, richer impact analysis, drift detection, context packaging, report verification, blueprint evolution. Basic impact and report storage move earlier only if P-001 is accepted.

Start drift detection with OpenAPI and database schema comparison. General code conformance is unresolved research.

## Exit gate
- [x] Seeded API and schema deviations are detected.
- [x] Known limits and false positives documented.
- [x] Traceability query from requirement to task works.
- [x] Context packs respect a stated size budget.

## Known limits and false positives (drift detection)
- **OpenAPI path parameters**: `api_contract` nodes with parameter names differing only in casing/placeholder style (e.g. `{id}` vs `{item_id}`) are reported as `missing_api` + `undocumented_api`.
- **Table name matching**: `data_entity` nodes match PostgreSQL tables via `data.table` or lowercased `title`; pluralization mismatches (e.g. `workspace` vs `workspaces`) are reported as `missing_table`.
- **Column types**: `detect_schema_drift` checks table and column presence; column type/nullability differences and general code conformance remain out of scope.
