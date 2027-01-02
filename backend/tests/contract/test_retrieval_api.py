"""Contract tests for the shared hybrid retrieval REST endpoint."""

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
def retrieval_client() -> Generator[TestClient, None, None]:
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


def test_retrieve_context_returns_contract_and_rejects_cross_workspace(
    retrieval_client: TestClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Retrieval returns revision, IDs, provenance, relevance, uncertainty, and graph expansion."""
    from mind.services.context_retrieval import ContextRetrievalService

    monkeypatch.setattr(
        ContextRetrievalService, "_encode_query", lambda self, query: [1.0, 0.0]
    )
    monkeypatch.setattr(
        ContextRetrievalService,
        "_embed_texts",
        lambda self, texts: [
            [1.0, 0.0] if ("auth" in text.lower() or "jwt" in text.lower()) else [0.0, 1.0]
            for text in texts
        ],
    )

    ws = retrieval_client.post("/api/v1/workspaces", json={"name": "Retrieval WS"}).json()
    other_ws = retrieval_client.post(
        "/api/v1/workspaces", json={"name": "Other Retrieval WS"}
    ).json()
    proj = retrieval_client.post(
        f"/api/v1/workspaces/{ws['id']}/projects",
        json={"name": "Retrieval Proj"},
    ).json()
    base = f"/api/v1/workspaces/{ws['id']}/projects/{proj['id']}"

    prop = retrieval_client.post(
        f"{base}/proposals",
        json={
            "base_revision": 0,
            "operations": [
                {
                    "op": "create_node",
                    "key": "COMP-AUTH",
                    "type": "component",
                    "title": "JWT auth service",
                    "data": {"description": "Verifies JWT tokens."},
                },
                {
                    "op": "create_node",
                    "key": "REQ-SEC",
                    "type": "requirement",
                    "title": "Require secure login",
                    "data": {"description": "Login must use JWT."},
                },
                {
                    "op": "create_node",
                    "key": "DEC-KEY",
                    "type": "decision",
                    "title": "Rotate signing keys",
                    "data": {
                        "context": "Token signing",
                        "choice": "Rotate keys",
                        "consequences": "Operational work",
                    },
                },
                {
                    "op": "create_edge",
                    "source_key": "COMP-AUTH",
                    "target_key": "REQ-SEC",
                    "type": "satisfies",
                },
                {
                    "op": "create_edge",
                    "source_key": "DEC-KEY",
                    "target_key": "COMP-AUTH",
                    "type": "constrains",
                },
            ],
            "rationale": "Seed retrieval graph",
            "actor": "human",
            "idempotency_key": "retrieval-seed-1",
        },
    )
    assert prop.status_code == 201, prop.text
    approve = retrieval_client.post(
        f"{base}/proposals/{prop.json()['id']}/approve",
        json={"decided_by": "abdul"},
    )
    assert approve.status_code == 200, approve.text

    nodes = retrieval_client.get(f"{base}/nodes").json()["items"]
    auth_id = next(n["id"] for n in nodes if n["key"] == "COMP-AUTH")
    attach = retrieval_client.post(
        f"{base}/context/attachments",
        json={
            "node_id": auth_id,
            "attachment_type": "specification",
            "title": "JWT spec",
            "content": "Use short-lived JWT tokens and rotate keys.",
        },
    )
    assert attach.status_code == 201, attach.text

    response = retrieval_client.post(
        f"{base}/context/retrieve",
        json={
            "query": "JWT authentication",
            "expected_revision": 1,
            "use_reranker": False,
        },
    )
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["project_id"] == proj["id"]
    assert data["graph_revision"] == 1
    assert auth_id in data["node_ids"]
    assert data["edge_ids"]
    assert data["citations"]
    assert data["uncertainty"]["notes"]
    assert all("relevance" in node for node in data["nodes"])
    assert all("provenance" in item for item in data["citations"])
    assert "graph_revision=1" in data["context_text"]

    stale = retrieval_client.post(
        f"{base}/context/retrieve",
        json={"query": "JWT authentication", "expected_revision": 0, "use_reranker": False},
    )
    assert stale.status_code == 409, stale.text
    assert stale.json()["error"]["code"] == "stale_revision"

    cross = retrieval_client.post(
        f"/api/v1/workspaces/{other_ws['id']}/projects/{proj['id']}/context/retrieve",
        json={"query": "JWT authentication", "use_reranker": False},
    )
    assert cross.status_code == 404
    assert cross.json()["error"]["code"] == "not_found"
