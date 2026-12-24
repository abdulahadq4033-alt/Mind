# Development standards

- Python 3.11+, type hints everywhere in `backend/src`, Ruff for lint and format, Mypy strict on new code.
- TypeScript strict; no unexplained `any`.
- Lock files committed; versions pinned.
- Configuration from environment; validate at startup.
- Schema changes only through Alembic, with a tested downgrade or a stated reason.
- Small modules, explicit names, comments for why.
- No speculative abstractions, except the inference port already approved.
- Pre-commit runs Ruff, formatting, secret detection and Conventional Commit checks.
