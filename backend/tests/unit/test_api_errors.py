"""Unit tests for the safe JSON envelope on unexpected server errors."""

from __future__ import annotations

from fastapi import FastAPI
from fastapi.testclient import TestClient

from mind.api.errors import register_exception_handlers


def test_unhandled_exception_returns_safe_json_envelope() -> None:
    """Unexpected exceptions return a safe JSON envelope without internals."""
    app = FastAPI()
    register_exception_handlers(app)

    @app.get("/boom")
    def boom() -> None:
        raise RuntimeError("secret internal detail")

    client = TestClient(app, raise_server_exceptions=False)
    response = client.get("/boom")

    assert response.status_code == 500
    body = response.json()
    assert body["error"]["code"] == "internal_error"
    assert body["error"]["message"] == "The server could not complete the request. Try again."
    assert "secret internal detail" not in response.text
