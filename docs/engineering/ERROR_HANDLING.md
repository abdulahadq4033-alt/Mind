# Error handling

- Domain errors are typed (`NotFound`, `ValidationFailed`, `StaleRevision`, `InvalidState`, `Conflict`, `Forbidden`); adapters map them.
- Never swallow exceptions or return partial writes as success.
- Clients get a stable code and safe message; details and stack traces go to logs.
- Retry only transient, idempotent operations, with a bound and backoff.
- Every external call has a timeout.
- Log with a request id; no secrets or full prompts by default.
