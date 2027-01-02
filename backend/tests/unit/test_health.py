"""Unit and smoke tests for the FastAPI skeleton."""

from fastapi.testclient import TestClient

from mind.api.app import create_app
from mind.config import Settings


def test_health_returns_ok() -> None:
    """GET /health returns 200 with status ok and configured environment."""
    app = create_app(Settings(environment="test"))
    client = TestClient(app)

    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "environment": "test"}


def test_cors_allows_frontend_origin_with_credentials() -> None:
    """Configured frontend origins receive CORS headers with credentials."""
    app = create_app(Settings(environment="test", cors_origins="http://localhost:3000"))
    client = TestClient(app)

    response = client.options(
        "/health",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "GET",
        },
    )

    assert response.status_code == 200
    assert response.headers.get("access-control-allow-origin") == "http://localhost:3000"
    assert response.headers.get("access-control-allow-credentials") == "true"
