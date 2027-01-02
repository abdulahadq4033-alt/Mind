"""Contract and PostgreSQL integration tests for graph read endpoints."""

from __future__ import annotations

import os
import uuid
from collections.abc import Generator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from mind.api.app import create_app
from mind.config import Settings, get_settings
from mind.repositories.db import create_db_engine, create_session_factory
from mind.repositories.models import Edge, Node, Project, Workspace


@pytest.fixture(scope="module")
def graph_client() -> Generator[tuple[TestClient, sessionmaker[Session]], None, None]:
    """Create a TestClient and session factory backed by mind_test."""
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
        user_id = authenticate_test_client(client)
        client.headers["X-Test-User-Id"] = str(user_id)
        yield client, factory
    engine.dispose()


def test_list_and_get_nodes_and_edges_with_isolation(
    graph_client: tuple[TestClient, sessionmaker[Session]],
) -> None:
    """Nodes and edges endpoints support filtering, pagination, and workspace isolation."""
    client, factory = graph_client
    owner_id = uuid.UUID(client.headers["X-Test-User-Id"])
    with factory() as session:
        ws1 = Workspace(name="Graph WS 1", owner_id=owner_id)
        ws2 = Workspace(name="Graph WS 2", owner_id=owner_id)
        session.add_all([ws1, ws2])
        session.flush()

        p1 = Project(workspace_id=ws1.id, name="Graph Proj 1")
        session.add(p1)
        session.flush()

        req = Node(
            project_id=p1.id,
            key="REQ-1",
            type="requirement",
            title="Member login",
            data={"priority": "high"},
        )
        comp = Node(
            project_id=p1.id,
            key="COMP-1",
            type="component",
            title="Auth service",
            data={"responsibility": "Authenticate members"},
        )
        session.add_all([req, comp])
        session.flush()

        edge = Edge(
            project_id=p1.id,
            source_id=comp.id,
            target_id=req.id,
            type="satisfies",
        )
        session.add(edge)
        session.commit()

        ws1_id, ws2_id, p1_id, req_id = ws1.id, ws2.id, p1.id, req.id

    nodes_res = client.get(f"/api/v1/workspaces/{ws1_id}/projects/{p1_id}/nodes?type=requirement")
    assert nodes_res.status_code == 200
    items = nodes_res.json()["items"]
    assert len(items) == 1
    assert items[0]["key"] == "REQ-1"

    node_res = client.get(f"/api/v1/workspaces/{ws1_id}/projects/{p1_id}/nodes/{req_id}")
    assert node_res.status_code == 200
    assert node_res.json()["title"] == "Member login"

    edges_res = client.get(f"/api/v1/workspaces/{ws1_id}/projects/{p1_id}/edges?type=satisfies")
    assert edges_res.status_code == 200
    assert len(edges_res.json()["items"]) == 1

    # Cross-workspace read returns 404.
    cross_res = client.get(f"/api/v1/workspaces/{ws2_id}/projects/{p1_id}/nodes")
    assert cross_res.status_code == 404
    assert cross_res.json()["error"]["code"] == "not_found"
