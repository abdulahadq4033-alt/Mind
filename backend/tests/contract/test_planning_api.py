"""Contract tests for /planning/draft and provider-free core functionality (U-02)."""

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


class _MockPlanningProvider:
    def __init__(self, payload: dict[str, object]) -> None:
        self._payload = payload

    def complete(self, *, system_prompt: str, user_prompt: str, model: str) -> ProviderResponse:
        return ProviderResponse(
            content=json.dumps(self._payload),
            model=model,
            input_tokens=40,
            output_tokens=20,
        )


@pytest.fixture(scope="module")
def pg_factory() -> Generator[sessionmaker[Session], None, None]:
    """Ensure mind_test is migrated and yield a session factory."""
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


def test_planning_draft_creates_pending_proposal_only(
    pg_factory: sessionmaker[Session],
) -> None:
    """Drafting via model creates a pending proposal; approved graph stays empty."""
    provider = _MockPlanningProvider(
        {
            "rationale": "Add auth component",
            "operations": [
                {
                    "op": "create_node",
                    "key": "COMP-AUTH",
                    "type": "component",
                    "title": "Auth service",
                    "data": {"responsibility": "Handle login"},
                }
            ],
        }
    )
    router = StaticRouter(settings=Settings(), providers={ProviderTarget.GROQ: provider})
    app = create_app(
        Settings(environment="test"),
        session_factory=pg_factory,
        inference_router=router,
    )

    from tests.contract.conftest import authenticate_test_client

    with TestClient(app) as client:
        authenticate_test_client(client)
        ws = client.post("/api/v1/workspaces", json={"name": "Plan WS"}).json()
        proj = client.post(
            f"/api/v1/workspaces/{ws['id']}/projects",
            json={"name": "Plan Proj"},
        ).json()
        base = f"/api/v1/workspaces/{ws['id']}/projects/{proj['id']}"

        draft = client.post(
            f"{base}/planning/draft",
            json={
                "task_type": "system_architecture",
                "prompt": "Add an auth component",
                "idempotency_key": "draft-1",
            },
        )
        assert draft.status_code == 201
        body = draft.json()
        assert body["proposal"]["status"] == "pending"
        assert body["proposal"]["actor"] == "model"
        assert body["metrics"]["input_tokens"] == 40

        nodes = client.get(f"{base}/nodes")
        assert nodes.status_code == 200
        assert nodes.json()["items"] == []


def test_core_features_work_without_provider_configured(
    pg_factory: sessionmaker[Session],
) -> None:
    """Core CRUD and proposals work with no provider; /planning/draft returns 503."""
    app = create_app(
        Settings(environment="test", groq_api_key=None, local_model_url=None),
        session_factory=pg_factory,
    )
    from tests.contract.conftest import authenticate_test_client

    with TestClient(app) as client:
        authenticate_test_client(client)
        ws = client.post("/api/v1/workspaces", json={"name": "NoAI WS"})
        assert ws.status_code == 201
        proj = client.post(
            f"/api/v1/workspaces/{ws.json()['id']}/projects",
            json={"name": "NoAI Proj"},
        )
        assert proj.status_code == 201

        draft = client.post(
            f"/api/v1/workspaces/{ws.json()['id']}/projects/{proj.json()['id']}/planning/draft",
            json={
                "task_type": "requirements",
                "prompt": "Draft req",
                "idempotency_key": "draft-noai",
            },
        )
        assert draft.status_code == 503
        assert draft.json()["error"]["code"] == "provider_unavailable"
