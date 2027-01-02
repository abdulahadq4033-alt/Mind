"""Shared authentication helper for contract TestClient fixtures."""

from __future__ import annotations

import uuid

from fastapi.testclient import TestClient


def authenticate_test_client(client: TestClient) -> uuid.UUID:
    """Register a unique test user on client and attach CSRF header; return user_id."""
    email = f"contract-{uuid.uuid4().hex[:10]}@mind.local"
    resp = client.post(
        "/api/v1/auth/register",
        json={"name": "Contract Tester", "email": email, "password": "ContractPassword123!"},
    )
    assert resp.status_code == 201, resp.text
    csrf = client.cookies.get("mind_csrf") or ""
    if csrf:
        client.headers["X-CSRF-Token"] = csrf
    return uuid.UUID(resp.json()["id"])
