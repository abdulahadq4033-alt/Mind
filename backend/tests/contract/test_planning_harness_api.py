"""Contract tests for /planning/sessions REST endpoints."""

from __future__ import annotations

import json
import os
from collections.abc import Generator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from mind.api.app import create_app
from mind.config import Settings, get_settings
from mind.inference.port import ProviderResponse, ProviderTarget
from mind.inference.routing import StaticRouter
from mind.repositories.db import create_db_engine, create_session_factory


class _SimpleHarnessMock:
    def complete(self, *, system_prompt: str, user_prompt: str, model: str) -> ProviderResponse:
        cap = str(json.loads(user_prompt)["capability"])
        if cap == "requirements_analysis":
            ops = [
                {
                    "op": "create_node",
                    "key": "REQ-API-1",
                    "type": "requirement",
                    "title": "Req",
                }
            ]
        elif cap == "feature_decomposition":
            ops = [
                {
                    "op": "create_node",
                    "key": "UI-API-1",
                    "type": "ui_view",
                    "title": "Home",
                    "data": {"route": "/"},
                }
            ]
        elif cap == "architecture_design":
            ops = [
                {
                    "op": "create_node",
                    "key": "COMP-API-1",
                    "type": "component",
                    "title": "Core",
                }
            ]
        elif cap == "database_design":
            ops = [
                {
                    "op": "create_node",
                    "key": "ENT-API-1",
                    "type": "data_entity",
                    "title": "items",
                }
            ]
        elif cap == "api_design":
            ops = [
                {
                    "op": "create_node",
                    "key": "API-API-1",
                    "type": "api_contract",
                    "title": "GET /items",
                }
            ]
        elif cap == "auth_security_planning":
            ops = [
                {
                    "op": "create_node",
                    "key": "AUTH-API-1",
                    "type": "auth_rule",
                    "title": "Require auth",
                }
            ]
        else:
            ops = [
                {
                    "op": "create_node",
                    "key": "TASK-API-1",
                    "type": "task",
                    "title": "Build core",
                }
            ]
        return ProviderResponse(
            content=json.dumps({"summary": f"Done {cap}", "operations": ops}),
            model=model,
            input_tokens=10,
            output_tokens=10,
        )


@pytest.fixture(scope="module")
def pg_factory() -> Generator[sessionmaker[Session], None, None]:
    """Ensure mind_test is migrated to head and yield session factory."""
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
    yield factory
    engine.dispose()


def test_planning_sessions_rest_contract(pg_factory: sessionmaker[Session]) -> None:
    """Create, list, get planning session and verify proposal integration."""
    router = StaticRouter(
        settings=Settings(), providers={ProviderTarget.GROQ: _SimpleHarnessMock()}
    )
    app = create_app(
        Settings(environment="test"),
        session_factory=pg_factory,
        inference_router=router,
    )

    from tests.contract.conftest import authenticate_test_client

    with TestClient(app) as client:
        authenticate_test_client(client)
        ws = client.post("/api/v1/workspaces", json={"name": "Harness API WS"}).json()
        proj = client.post(
            f"/api/v1/workspaces/{ws['id']}/projects",
            json={"name": "Harness API Proj"},
        ).json()
        base = f"/api/v1/workspaces/{ws['id']}/projects/{proj['id']}"

        created = client.post(
            f"{base}/planning/sessions",
            json={
                "objective": "Build a simple app",
                "requested_capabilities": ["implementation_planning"],
            },
        )
        assert created.status_code == 201
        body = created.json()
        assert body["status"] == "completed"
        assert body["proposal_id"] is not None
        session_id = body["id"]

        listed = client.get(f"{base}/planning/sessions")
        assert listed.status_code == 200
        assert len(listed.json()["items"]) == 1

        fetched = client.get(f"{base}/planning/sessions/{session_id}")
        assert fetched.status_code == 200
        assert fetched.json()["id"] == session_id

        # Resuming a completed session returns 409 invalid_state.
        resumed = client.post(f"{base}/planning/sessions/{session_id}/resume")
        assert resumed.status_code == 409
        assert resumed.json()["error"]["code"] == "invalid_state"
