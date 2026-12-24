# Phase 0: Feasibility validation

**Objective:** find out whether typed graph context beats ordinary documentation, and set up the harness.
**Depends on:** nothing. **Status:** not started (the harness documents are drafted, awaiting review).

## Scope
A hand-written graph, a matching `docs` baseline with the **same facts**, scenarios and scoring. A throwaway traversal script is allowed only as an approved task. No product code.

## Sample project (proposed: library booking app)
Requirements R1 member login, R2 book a copy, R3 cancel booking. Components: auth, booking, notification. Entities: member, copy, booking. APIs: `POST /login`, `POST /bookings`, `DELETE /bookings/{id}`. Plus views and tasks.

## Candidate scenarios
1. Password login becomes OAuth.
2. Booking gains multiple copies.
3. Member ids change from integer to UUID.
4. Cancellation gets a 24-hour limit.
5. Add a librarian role.
6. `POST /bookings` response changes.
7. Email notifications become SMS.
8. Soft-delete bookings.
9. Add rate limiting to login.
10. Remove the cancellation requirement.

## Method
Write expected affected items **before** running anything. Give the same agent and model each scenario twice, once per context, in fresh sessions. Record missed impacts, false positives and context size. Note that one author writing both inputs and answers can bias the result.

## Deliverables
Graph file, baseline docs, answer key, results table, go/no-go decision (ADR).

## Exit gate (threshold proposed, U-03)
- [ ] All ten scenarios scored in both conditions.
- [ ] Graph condition has clearly fewer missed impacts without many more false positives.
- [ ] Human records go, change or stop.
- [ ] Both agents confirmed to load AGENTS.md.
