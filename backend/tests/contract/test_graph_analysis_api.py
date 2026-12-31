"""Contract tests for NetworkX /analysis REST endpoints."""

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
def analysis_client() -> Generator[TestClient, None, None]:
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


def test_analysis_summary_and_impact_endpoints(analysis_client: TestClient) -> None:
    """Verify /analysis/summary, /analysis/impact/{node_id}, and workspace isolation."""
    ws1 = analysis_client.post("/api/v1/workspaces", json={"name": "Analysis WS 1"}).json()
    ws2 = analysis_client.post("/api/v1/workspaces", json={"name": "Analysis WS 2"}).json()
    proj = analysis_client.post(
        f"/api/v1/workspaces/{ws1['id']}/projects",
        json={"name": "Analysis Proj"},
    ).json()
    base = f"/api/v1/workspaces/{ws1['id']}/projects/{proj['id']}"

    prop = analysis_client.post(
        f"{base}/proposals",
        json={
            "base_revision": 0,
            "operations": [
                {"op": "create_node", "key": "ENT-1", "type": "data_entity", "title": "users"},
                {"op": "create_node", "key": "API-1", "type": "api_contract", "title": "GET /u"},
                {"op": "create_node", "key": "UI-1", "type": "ui_view", "title": "Users page"},
                {
                    "op": "create_edge",
                    "source_key": "API-1",
                    "target_key": "ENT-1",
                    "type": "depends_on",
                },
                {
                    "op": "create_edge",
                    "source_key": "UI-1",
                    "target_key": "API-1",
                    "type": "depends_on",
                },
            ],
            "rationale": "Seed analysis graph",
            "actor": "human",
            "idempotency_key": "analysis-seed-1",
        },
    ).json()
    analysis_client.post(f"{base}/proposals/{prop['id']}/approve", json={"decided_by": "abdul"})

    nodes = analysis_client.get(f"{base}/nodes").json()["items"]
    ent_id = next(n["id"] for n in nodes if n["key"] == "ENT-1")

    summary = analysis_client.get(f"{base}/analysis/summary")
    assert summary.status_code == 200
    assert summary.json()["node_count"] == 3
    assert summary.json()["task_dag_valid"] is True

    impact = analysis_client.get(f"{base}/analysis/impact/{ent_id}")
    assert impact.status_code == 200
    assert impact.json()["direct_affected"] == ["API-1"]
    assert impact.json()["transitive_affected"] == ["UI-1"]

    # Cross-workspace isolation returns 404.
    cross = analysis_client.get(
        f"/api/v1/workspaces/{ws2['id']}/projects/{proj['id']}/analysis/summary"
    )
    assert cross.status_code == 404
