"""Integration tests for guest demo onboarding, demo account workspace seeding, and isolation."""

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


def test_guest_demo_onboarding_and_workspace_isolation(pg_factory: sessionmaker[Session]) -> None:
    """Scenario A & Security: guest email creates isolated demo session & seeded workspace."""
    settings = Settings(database_url=get_settings().test_database_url, enable_demo_auth=True)
    app = create_app(settings=settings, session_factory=pg_factory)

    # 1. Registered user creates a private project.
    real_email = f"realuser-{uuid.uuid4().hex[:8]}@example.com"
    reg_client = TestClient(app)
    reg_resp = reg_client.post(
        "/api/v1/auth/register",
        json={
            "name": "Real User",
            "email": real_email,
            "password": "StrongPassword123!",
        },
    )
    assert reg_resp.status_code == 201
    csrf_reg = reg_client.cookies.get("mind_csrf") or ""
    ws_reg = reg_client.post(
        "/api/v1/workspaces",
        json={"name": "Private Prod WS"},
        headers={"X-CSRF-Token": csrf_reg},
    )
    assert ws_reg.status_code == 201
    private_ws_id = ws_reg.json()["id"]

    # 2. Invalid email rejected on /demo/session.
    guest_client = TestClient(app)
    bad_resp = guest_client.post("/api/v1/auth/demo/session", json={"email": "not-an-email"})
    assert bad_resp.status_code == 422

    # 3. Guest submits even the registered user's email -> gets ISOLATED demo session, NOT real user.
    ok_resp = guest_client.post(
        "/api/v1/auth/demo/session",
        json={"email": real_email},
    )
    assert ok_resp.status_code == 200
    body = ok_resp.json()
    assert body["success"] is True
    assert body["session_type"] == "demo"
    assert body["user"]["is_demo"] is True
    assert body["user"]["role"] == "demo"
    assert body["user"]["id"] != reg_resp.json()["id"]

    demo_ws_id = body["workspace"]["id"]
    assert demo_ws_id != private_ws_id

    # 4. Demo projects load without Authentication required error, and plan tables have `columns`.
    projs = guest_client.get(f"/api/v1/workspaces/{demo_ws_id}/projects")
    assert projs.status_code == 200
    items = projs.json()["items"]
    assert len(items) >= 2
    for proj in items:
        plan = (proj.get("workspace_state") or {}).get("plan") or {}
        for tbl in plan.get("tables") or []:
            assert isinstance(tbl.get("columns"), list)

    # 5. Repeat call does NOT duplicate sample projects.
    ok_resp_2 = guest_client.post(
        "/api/v1/auth/demo/session",
        json={"email": real_email},
    )
    assert ok_resp_2.status_code == 200
    projs_2 = guest_client.get(f"/api/v1/workspaces/{demo_ws_id}/projects")
    assert len(projs_2.json()["items"]) == len(projs.json()["items"])

    # 6. Guest demo user CANNOT access registered user's private workspace.
    forbidden = guest_client.get(f"/api/v1/workspaces/{private_ws_id}/projects")
    assert forbidden.status_code in (403, 404)


def test_existing_demo_account_loads_seeded_projects(pg_factory: sessionmaker[Session]) -> None:
    """Scenario B: /api/v1/auth/demo issues session, seeds workspace, and loads projects."""
    settings = Settings(database_url=get_settings().test_database_url, enable_demo_auth=True)
    app = create_app(settings=settings, session_factory=pg_factory)
    client = TestClient(app)

    demo_resp = client.post("/api/v1/auth/demo")
    assert demo_resp.status_code == 200
    assert demo_resp.json()["is_demo"] is True

    me_resp = client.get("/api/v1/auth/me")
    assert me_resp.status_code == 200
    assert me_resp.json()["is_demo"] is True

    ws_list = client.get("/api/v1/workspaces?limit=50")
    assert ws_list.status_code == 200
    items = ws_list.json()["items"]
    assert len(items) >= 1
    ws_id = items[0]["id"]

    projs = client.get(f"/api/v1/workspaces/{ws_id}/projects")
    assert projs.status_code == 200
    assert len(projs.json()["items"]) >= 2

    # Logout clears session.
    assert client.post("/api/v1/auth/logout").status_code == 204
    assert client.get("/api/v1/auth/me").status_code == 401
