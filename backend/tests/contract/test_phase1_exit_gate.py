"""Phase 1 exit-gate contract tests: Phase 0 library booking sample & OpenAPI."""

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
def exit_gate_client() -> Generator[TestClient, None, None]:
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


def test_phase0_library_booking_sample_loads_via_api(exit_gate_client: TestClient) -> None:
    """Load the complete Phase 0 library booking graph through proposals and approval."""
    ws = exit_gate_client.post("/api/v1/workspaces", json={"name": "Library WS"}).json()
    proj = exit_gate_client.post(
        f"/api/v1/workspaces/{ws['id']}/projects",
        json={"name": "Library Booking App"},
    ).json()
    base = f"/api/v1/workspaces/{ws['id']}/projects/{proj['id']}"

    operations = [
        # Requirements R1-R3
        {
            "op": "create_node",
            "key": "REQ-1",
            "type": "requirement",
            "title": "Member login",
            "data": {"priority": "must"},
        },
        {
            "op": "create_node",
            "key": "REQ-2",
            "type": "requirement",
            "title": "Book a copy",
            "data": {"priority": "must"},
        },
        {
            "op": "create_node",
            "key": "REQ-3",
            "type": "requirement",
            "title": "Cancel booking",
            "data": {"priority": "must"},
        },
        # Components
        {
            "op": "create_node",
            "key": "COMP-AUTH",
            "type": "component",
            "title": "auth",
            "data": {"responsibility": "Authenticate library members"},
        },
        {
            "op": "create_node",
            "key": "COMP-BOOKING",
            "type": "component",
            "title": "booking",
            "data": {"responsibility": "Create and cancel copy bookings"},
        },
        {
            "op": "create_node",
            "key": "COMP-NOTIFY",
            "type": "component",
            "title": "notification",
            "data": {"responsibility": "Send booking confirmation emails"},
        },
        # Data entities
        {
            "op": "create_node",
            "key": "ENT-MEMBER",
            "type": "data_entity",
            "title": "member",
            "data": {"fields": ["id: int", "email: str", "password_hash: str"]},
        },
        {
            "op": "create_node",
            "key": "ENT-COPY",
            "type": "data_entity",
            "title": "copy",
            "data": {"fields": ["id: int", "book_id: int", "available: bool"]},
        },
        {
            "op": "create_node",
            "key": "ENT-BOOKING",
            "type": "data_entity",
            "title": "booking",
            "data": {"fields": ["id: int", "member_id: int", "copy_id: int"]},
        },
        # API contracts
        {
            "op": "create_node",
            "key": "API-LOGIN",
            "type": "api_contract",
            "title": "POST /login",
            "data": {"method": "POST", "path": "/login"},
        },
        {
            "op": "create_node",
            "key": "API-BOOK",
            "type": "api_contract",
            "title": "POST /bookings",
            "data": {"method": "POST", "path": "/bookings"},
        },
        {
            "op": "create_node",
            "key": "API-CANCEL",
            "type": "api_contract",
            "title": "DELETE /bookings/{id}",
            "data": {"method": "DELETE", "path": "/bookings/{id}"},
        },
        # UI views and tasks
        {
            "op": "create_node",
            "key": "UI-LOGIN",
            "type": "ui_view",
            "title": "Login page",
            "data": {"route": "/login"},
        },
        {
            "op": "create_node",
            "key": "TASK-BOOK",
            "type": "task",
            "title": "Implement booking endpoint",
            "data": {"phase": "sample"},
        },
        # Typed edges
        {
            "op": "create_edge",
            "source_key": "COMP-AUTH",
            "target_key": "REQ-1",
            "type": "satisfies",
        },
        {
            "op": "create_edge",
            "source_key": "COMP-BOOKING",
            "target_key": "REQ-2",
            "type": "satisfies",
        },
        {
            "op": "create_edge",
            "source_key": "COMP-BOOKING",
            "target_key": "REQ-3",
            "type": "satisfies",
        },
        {
            "op": "create_edge",
            "source_key": "API-LOGIN",
            "target_key": "ENT-MEMBER",
            "type": "depends_on",
        },
        {
            "op": "create_edge",
            "source_key": "API-BOOK",
            "target_key": "ENT-BOOKING",
            "type": "depends_on",
        },
        {
            "op": "create_edge",
            "source_key": "API-BOOK",
            "target_key": "ENT-COPY",
            "type": "depends_on",
        },
        {
            "op": "create_edge",
            "source_key": "API-CANCEL",
            "target_key": "ENT-BOOKING",
            "type": "depends_on",
        },
        {
            "op": "create_edge",
            "source_key": "COMP-NOTIFY",
            "target_key": "COMP-BOOKING",
            "type": "depends_on",
        },
        {
            "op": "create_edge",
            "source_key": "UI-LOGIN",
            "target_key": "API-LOGIN",
            "type": "depends_on",
        },
        {
            "op": "create_edge",
            "source_key": "TASK-BOOK",
            "target_key": "API-BOOK",
            "type": "implements",
        },
    ]

    prop = exit_gate_client.post(
        f"{base}/proposals",
        json={
            "base_revision": 0,
            "operations": operations,
            "rationale": "Load Phase 0 library booking sample project",
            "actor": "human",
            "idempotency_key": "phase0-sample-load",
        },
    )
    assert prop.status_code == 201
    prop_id = prop.json()["id"]

    approved = exit_gate_client.post(
        f"{base}/proposals/{prop_id}/approve",
        json={"decided_by": "abdul", "comment": "Phase 1 exit gate sample"},
    )
    assert approved.status_code == 200
    rev = approved.json()["revision"]
    assert rev["number"] == 1
    assert len(rev["snapshot"]["nodes"]) == 14
    assert len(rev["snapshot"]["edges"]) == 10

    nodes_res = exit_gate_client.get(f"{base}/nodes?limit=50")
    assert nodes_res.status_code == 200
    assert len(nodes_res.json()["items"]) == 14

    edges_res = exit_gate_client.get(f"{base}/edges?limit=50")
    assert edges_res.status_code == 200
    assert len(edges_res.json()["items"]) == 10


def test_openapi_schema_contains_phase1_routes(exit_gate_client: TestClient) -> None:
    """FastAPI OpenAPI schema exposes all Phase 1 REST routes."""
    res = exit_gate_client.get("/openapi.json")
    assert res.status_code == 200
    paths = set(res.json()["paths"].keys())
    expected_paths = {
        "/health",
        "/api/v1/workspaces",
        "/api/v1/workspaces/{workspace_id}",
        "/api/v1/workspaces/{workspace_id}/projects",
        "/api/v1/workspaces/{workspace_id}/projects/{project_id}",
        "/api/v1/workspaces/{workspace_id}/projects/{project_id}/nodes",
        "/api/v1/workspaces/{workspace_id}/projects/{project_id}/nodes/{node_id}",
        "/api/v1/workspaces/{workspace_id}/projects/{project_id}/edges",
        "/api/v1/workspaces/{workspace_id}/projects/{project_id}/proposals",
        "/api/v1/workspaces/{workspace_id}/projects/{project_id}/proposals/{proposal_id}",
        "/api/v1/workspaces/{workspace_id}/projects/{project_id}/proposals/{proposal_id}/approve",
        "/api/v1/workspaces/{workspace_id}/projects/{project_id}/proposals/{proposal_id}/reject",
        "/api/v1/workspaces/{workspace_id}/projects/{project_id}/revisions",
        "/api/v1/workspaces/{workspace_id}/projects/{project_id}/revisions/{revision_number}",
        "/api/v1/workspaces/{workspace_id}/projects/{project_id}/decisions",
    }
    assert expected_paths.issubset(paths)
