# Phase 4: Planning intelligence

**Objective:** models draft proposals that a human can accept or edit.
**Depends on:** Phase 3. **Status:** not started.

## Scope, one module at a time
Requirements, system architecture, database, API, security, frontend/UX, infrastructure, task planning, validation. These are prompts and schemas in one pipeline, not separate autonomous agents. "Validation" here reviews the blueprint; comparing it with code is Phase 5.

## Gate per module
- [ ] Fixed evaluation inputs with a written rubric.
- [ ] Output passes schema and semantic checks.
- [ ] Only proposals are written.
- [ ] Rate limit and provider failure tested.
- [ ] Human judges it useful before the next module starts.

## Phase exit gate
- [ ] Every approved module passed its gate.
- [ ] Core features still work with no provider (if U-02 accepted).
