"""Contract & PostgreSQL integration tests for Phase 5 verification endpoints."""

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
def verify_client() -> Generator[TestClient, None, None]:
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


def test_verification_traceability_drift_and_context_pack(
    verify_client: TestClient,
) -> None:
    """Verify traceability, live DB + OpenAPI drift detection, and budgeted context packs."""
    ws = verify_client.post("/api/v1/workspaces", json={"name": "Verify WS"}).json()
    proj = verify_client.post(
        f"/api/v1/workspaces/{ws['id']}/projects",
        json={"name": "Verify Proj"},
    ).json()
    base = f"/api/v1/workspaces/{ws['id']}/projects/{proj['id']}"

    prop = verify_client.post(
        f"{base}/proposals",
        json={
            "base_revision": 0,
            "operations": [
                {
                    "op": "create_node",
                    "key": "REQ-1",
                    "type": "requirement",
                    "title": "Workspace management",
                },
                {
                    "op": "create_node",
                    "key": "TASK-1",
                    "type": "task",
                    "title": "Implement workspaces",
                },
                {
                    "op": "create_edge",
                    "source_key": "TASK-1",
                    "target_key": "REQ-1",
                    "type": "implements",
                },
                {
                    "op": "create_node",
                    "key": "API-MISSING",
                    "type": "api_contract",
                    "title": "POST /missing",
                    "data": {"method": "POST", "path": "/missing"},
                },
                {
                    "op": "create_node",
                    "key": "ENT-WS",
                    "type": "data_entity",
                    "title": "workspaces",
                    "data": {"table": "workspaces", "fields": ["id: uuid", "ghost_col: text"]},
                },
            ],
            "rationale": "Seed verification graph",
            "actor": "human",
            "idempotency_key": "verify-seed-1",
        },
    ).json()
    verify_client.post(f"{base}/proposals/{prop['id']}/approve", json={"decided_by": "abdul"})

    nodes = verify_client.get(f"{base}/nodes").json()["items"]
    req_id = next(n["id"] for n in nodes if n["key"] == "REQ-1")

    trace = verify_client.get(f"{base}/verification/traceability/{req_id}")
    assert trace.status_code == 200
    assert trace.json()["tasks"][0]["task_key"] == "TASK-1"

    drift = verify_client.post(
        f"{base}/verification/drift",
        json={
            "openapi_paths": {"/health": {"get": {}}},
            "check_db_schema": True,
        },
    )
    assert drift.status_code == 200
    found = {(i["kind"], i["target"]) for i in drift.json()["items"]}
    assert ("missing_api", "POST /missing") in found
    assert ("undocumented_api", "GET /health") in found
    assert ("missing_column", "workspaces.ghost_col") in found

    pack = verify_client.post(
        f"{base}/verification/context-pack",
        json={"seed_keys": ["REQ-1"], "max_nodes": 1, "max_chars": 4000},
    )
    assert pack.status_code == 200
    assert len(pack.json()["nodes"]) == 1
    assert pack.json()["truncated"] is True
