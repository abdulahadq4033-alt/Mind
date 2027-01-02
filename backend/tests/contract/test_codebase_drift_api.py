"""Contract tests for /verification/codebase-drift endpoint using Grimp."""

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
def codebase_client() -> Generator[TestClient, None, None]:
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


def test_codebase_drift_endpoint_on_mind_package(codebase_client: TestClient) -> None:
    """POST /verification/codebase-drift detects missing modules and undeclared imports."""
    ws = codebase_client.post("/api/v1/workspaces", json={"name": "Codebase WS"}).json()
    proj = codebase_client.post(
        f"/api/v1/workspaces/{ws['id']}/projects",
        json={"name": "Codebase Proj"},
    ).json()
    base = f"/api/v1/workspaces/{ws['id']}/projects/{proj['id']}"

    prop = codebase_client.post(
        f"{base}/proposals",
        json={
            "base_revision": 0,
            "operations": [
                {
                    "op": "create_node",
                    "key": "COMP-SVC",
                    "type": "component",
                    "title": "Services",
                    "data": {"module": "mind.services.proposals"},
                },
                {
                    "op": "create_node",
                    "key": "COMP-DOM",
                    "type": "component",
                    "title": "Domain",
                    "data": {"module": "mind.domain.errors"},
                },
                {
                    "op": "create_node",
                    "key": "COMP-NONE",
                    "type": "component",
                    "title": "Missing",
                    "data": {"module": "mind.does_not_exist"},
                },
            ],
            "rationale": "Map Mind components",
            "actor": "human",
            "idempotency_key": "codebase-seed-1",
        },
    ).json()
    codebase_client.post(f"{base}/proposals/{prop['id']}/approve", json={"decided_by": "abdul"})

    res = codebase_client.post(
        f"{base}/verification/codebase-drift",
        json={"package_name": "mind"},
    )
    assert res.status_code == 200
    found = {(i["kind"], i["target"]) for i in res.json()["items"]}
    assert ("missing_module", "mind.does_not_exist") in found
    assert ("undocumented_dependency", "mind.services.proposals -> mind.domain.errors") in found
