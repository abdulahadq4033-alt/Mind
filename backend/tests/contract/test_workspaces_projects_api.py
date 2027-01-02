"""Contract tests for /api/v1 workspaces and projects REST endpoints."""

from __future__ import annotations

import os
import uuid
from collections.abc import Generator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient

from mind.api.app import create_app
from mind.config import Settings, get_settings
from mind.repositories.db import create_db_engine, create_session_factory


@pytest.fixture(scope="module")
def client() -> Generator[TestClient, None, None]:
    """Create a TestClient backed by mind_test PostgreSQL."""
    settings = get_settings()
    backend_dir = Path(__file__).resolve().parents[2]
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "migrations"))

    previous = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = settings.test_database_url
    try:
        command.upgrade(alembic_cfg, "head")
    finally:
        if previous is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = previous

    engine = create_db_engine(settings.test_database_url)
    factory = create_session_factory(engine)
    app = create_app(Settings(environment="test"), session_factory=factory)
    from tests.contract.conftest import authenticate_test_client

    with TestClient(app) as test_client:
        authenticate_test_client(test_client)
        yield test_client
    engine.dispose()


def test_workspace_project_crud_and_isolation(client: TestClient) -> None:
    """Create, list, get, and verify cross-workspace isolation and error envelope."""
    r1 = client.post("/api/v1/workspaces", json={"name": "WS One"})
    assert r1.status_code == 201
    ws1_id = r1.json()["id"]

    r2 = client.post("/api/v1/workspaces", json={"name": "WS Two"})
    assert r2.status_code == 201
    ws2_id = r2.json()["id"]

    p1 = client.post(f"/api/v1/workspaces/{ws1_id}/projects", json={"name": "Mind Core"})
    assert p1.status_code == 201
    proj_data = p1.json()
    assert proj_data["workspace_id"] == ws1_id
    assert proj_data["current_revision"] == 0
    proj_id = proj_data["id"]

    # Same workspace succeeds.
    get_ok = client.get(f"/api/v1/workspaces/{ws1_id}/projects/{proj_id}")
    assert get_ok.status_code == 200
    assert get_ok.json()["id"] == proj_id

    # Cross-workspace returns 404 with standard error envelope.
    get_cross = client.get(f"/api/v1/workspaces/{ws2_id}/projects/{proj_id}")
    assert get_cross.status_code == 404
    body = get_cross.json()
    assert body["error"]["code"] == "not_found"
    assert isinstance(body["error"]["message"], str)
    assert isinstance(body["error"]["details"], dict)


def test_pagination_and_validation_errors(client: TestClient) -> None:
    """Cursor pagination works and invalid inputs return 422 error envelope."""
    for idx in range(3):
        res = client.post("/api/v1/workspaces", json={"name": f"Page WS {idx}"})
        assert res.status_code == 201

    page1 = client.get("/api/v1/workspaces?limit=2")
    assert page1.status_code == 200
    data1 = page1.json()
    assert len(data1["items"]) == 2
    assert data1["next_cursor"] is not None

    page2 = client.get(f"/api/v1/workspaces?limit=2&cursor={data1['next_cursor']}")
    assert page2.status_code == 200
    assert len(page2.json()["items"]) >= 1

    bad_cursor = client.get("/api/v1/workspaces?cursor=invalid")
    assert bad_cursor.status_code == 422
    assert bad_cursor.json()["error"]["code"] == "validation_failed"

    missing_ws = client.get(f"/api/v1/workspaces/{uuid.uuid4()}")
    assert missing_ws.status_code == 404
    assert missing_ws.json()["error"]["code"] == "not_found"
