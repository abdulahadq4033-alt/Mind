"""Contract tests for POST /planning/ingest using MarkItDown and LangGraph."""

from __future__ import annotations

import base64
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


class _IngestMockProvider:
    def complete(self, *, system_prompt: str, user_prompt: str, model: str) -> ProviderResponse:
        payload = {
            "summary": "Extracted requirement from spec",
            "operations": [
                {
                    "op": "create_node",
                    "key": "REQ-ING-1",
                    "type": "requirement",
                    "title": "OAuth2 login",
                }
            ],
        }
        return ProviderResponse(
            content=json.dumps(payload),
            model=model,
            input_tokens=15,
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


def test_planning_ingest_endpoint(pg_factory: sessionmaker[Session]) -> None:
    """POST /planning/ingest converts document via MarkItDown and creates pending proposal."""
    router = StaticRouter(
        settings=Settings(), providers={ProviderTarget.GROQ: _IngestMockProvider()}
    )
    app = create_app(
        Settings(environment="test"),
        session_factory=pg_factory,
        inference_router=router,
    )

    from tests.contract.conftest import authenticate_test_client

    with TestClient(app) as client:
        authenticate_test_client(client)
        ws = client.post("/api/v1/workspaces", json={"name": "Ingest WS"}).json()
        proj = client.post(
            f"/api/v1/workspaces/{ws['id']}/projects",
            json={"name": "Ingest Proj"},
        ).json()
        base = f"/api/v1/workspaces/{ws['id']}/projects/{proj['id']}"

        encoded = base64.b64encode(b"<h1>Requirements</h1><p>Support OAuth2 login.</p>").decode(
            "ascii"
        )
        res = client.post(
            f"{base}/planning/ingest",
            json={
                "filename": "spec.html",
                "content_base64": encoded,
                "objective": "Extract requirements from uploaded spec",
                "requested_capabilities": ["requirements_analysis"],
            },
        )
        assert res.status_code == 201
        body = res.json()
        assert body["filename"] == "spec.html"
        assert body["ingested_char_count"] > 0
        assert body["session"]["status"] == "completed"
        assert body["session"]["proposal_id"] is not None
