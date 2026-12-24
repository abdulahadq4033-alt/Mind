# Docker setup (Phase 1, planned)

Docker Compose runs PostgreSQL only at first; the API runs on the host.

Requirements for the compose file: pinned major image tag, port bound to `127.0.0.1`, named volume, health check, credentials from `.env`, a separate test database. `docker compose down -v` deletes data and needs approval.
