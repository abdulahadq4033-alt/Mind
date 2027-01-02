"""Contract tests for proposals, approvals, revisions, and decisions REST APIs."""

from __future__ import annotations

import os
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
def api_client() -> Generator[TestClient, None, None]:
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

    with TestClient(app) as client:
        authenticate_test_client(client)
        yield client
    engine.dispose()


def test_proposal_lifecycle_contract(api_client: TestClient) -> None:
    """End-to-end REST contract for create, approve, stale, reject, revisions, decisions."""
    ws = api_client.post("/api/v1/workspaces", json={"name": "Contract WS"}).json()
    proj = api_client.post(
        f"/api/v1/workspaces/{ws['id']}/projects", json={"name": "Contract Proj"}
    ).json()
    base_url = f"/api/v1/workspaces/{ws['id']}/projects/{proj['id']}"

    # 1. Create two pending proposals at base_revision 0.
    p1 = api_client.post(
        f"{base_url}/proposals",
        json={
            "base_revision": 0,
            "operations": [
                {
                    "op": "create_node",
                    "key": "DEC-1",
                    "type": "decision",
                    "title": "Use FastAPI",
                    "data": {
                        "context": "Need Python API",
                        "choice": "FastAPI",
                        "consequences": "Typed OpenAPI",
                    },
                }
            ],
            "rationale": "Initial ADR",
            "actor": "human",
            "idempotency_key": "api-p1",
        },
    )
    assert p1.status_code == 201
    p1_id = p1.json()["id"]

    p2 = api_client.post(
        f"{base_url}/proposals",
        json={
            "base_revision": 0,
            "operations": [
                {"op": "create_node", "key": "C-STALE", "type": "component", "title": "Stale"}
            ],
            "rationale": "Will become stale",
            "actor": "agent",
            "idempotency_key": "api-p2",
        },
    )
    assert p2.status_code == 201
    p2_id = p2.json()["id"]

    # 2. Approve p1 -> 200, revision 1, decision visible.
    app_res = api_client.post(
        f"{base_url}/proposals/{p1_id}/approve",
        json={"decided_by": "abdul", "comment": "Approved"},
    )
    assert app_res.status_code == 200
    assert app_res.json()["revision"]["number"] == 1
    assert app_res.json()["proposal"]["status"] == "approved"

    # 3. Approving stale p2 -> 409 stale_revision.
    stale_res = api_client.post(
        f"{base_url}/proposals/{p2_id}/approve",
        json={"decided_by": "abdul"},
    )
    assert stale_res.status_code == 409
    assert stale_res.json()["error"]["code"] == "stale_revision"

    # 4. Revisions & decisions endpoints return expected data.
    revs = api_client.get(f"{base_url}/revisions")
    assert revs.status_code == 200
    assert len(revs.json()["items"]) == 1

    rev1 = api_client.get(f"{base_url}/revisions/1")
    assert rev1.status_code == 200
    assert rev1.json()["proposal_id"] == p1_id

    decs = api_client.get(f"{base_url}/decisions")
    assert decs.status_code == 200
    assert decs.json()["items"][0]["key"] == "DEC-1"

    # 5. Create and reject p3 at base_revision 1.
    p3 = api_client.post(
        f"{base_url}/proposals",
        json={
            "base_revision": 1,
            "operations": [
                {"op": "create_node", "key": "C-REJ", "type": "component", "title": "Rejected"}
            ],
            "rationale": "Reject test",
            "actor": "model",
            "idempotency_key": "api-p3",
        },
    )
    assert p3.status_code == 201
    rej_res = api_client.post(
        f"{base_url}/proposals/{p3.json()['id']}/reject",
        json={"decided_by": "abdul", "comment": "No"},
    )
    assert rej_res.status_code == 200
    assert rej_res.json()["proposal"]["status"] == "rejected"
    assert rej_res.json()["approval"]["decision"] == "rejected"
