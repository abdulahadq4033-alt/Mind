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
