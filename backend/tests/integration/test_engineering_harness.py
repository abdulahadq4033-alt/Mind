"""Integration tests for the AI Engineering Harness (Tool Registry, Runtime, Orchestrator, API)."""

from __future__ import annotations

import os
import tempfile
from collections.abc import Generator
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from mind.api.app import create_app
from mind.config import Settings, get_settings
from mind.domain.errors import ForbiddenError
from mind.harness.runtime import SandboxedExecutionRuntime
from mind.harness.tool_registry import EngineeringToolRegistry, PermissionTier
from mind.repositories.db import create_db_engine, create_session_factory


@pytest.fixture(scope="module")
def pg_factory() -> Generator[sessionmaker[Session], None, None]:
    """Ensure mind_test is migrated to 0010 and yield a session factory."""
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


def test_tool_registry_and_sandboxed_runtime_boundaries() -> None:
    """Verify permission tiers, path traversal protection, .env blocking, and command allow-list."""
    reg = EngineeringToolRegistry()
    assert reg.get_tool("get_project_context").permission_tier == PermissionTier.READ_ONLY
    assert reg.get_tool("modify_infrastructure_blueprint").requires_approval is True

    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        (root / ".env").write_text("SECRET=123", encoding="utf-8")
        (root / "app.py").write_text("print('ok')", encoding="utf-8")
        rt = SandboxedExecutionRuntime(root)

        assert rt.list_files() == ["app.py"]
        assert rt.read_file("app.py") == "print('ok')"

        with pytest.raises(ForbiddenError):
            rt.read_file(".env")
        with pytest.raises(ForbiddenError):
            rt.read_file("../outside.txt")
        with pytest.raises(ForbiddenError):
            rt.run_allowed_check("rm_rf_root")


def test_harness_run_approval_and_cancel_lifecycle(pg_factory: sessionmaker[Session]) -> None:
    """Verify read-only completion, sensitive approval gating, execution, and cancel."""
    settings = Settings(database_url=get_settings().test_database_url, enable_demo_auth=True)
    app = create_app(settings=settings, session_factory=pg_factory)
    client = TestClient(app)

    demo = client.post("/api/v1/auth/demo")
    assert demo.status_code == 200
    csrf = client.cookies.get("mind_csrf") or ""
    headers = {"X-CSRF-Token": csrf}

    ws_id = client.get("/api/v1/workspaces").json()["items"][0]["id"]
    proj_id = client.get(f"/api/v1/workspaces/{ws_id}/projects").json()["items"][0]["id"]

    # 1. Tools endpoint
    tools_resp = client.get(f"/api/v1/workspaces/{ws_id}/projects/{proj_id}/harness/tools")
    assert tools_resp.status_code == 200
    assert len(tools_resp.json()["items"]) >= 8

    # 2. Read-only run completes immediately
    ro_resp = client.post(
        f"/api/v1/workspaces/{ws_id}/projects/{proj_id}/harness/runs",
        json={"objective": "Analyze project architecture and dependencies", "workspace_section": "architecture"},
        headers=headers,
    )
    assert ro_resp.status_code == 201
    assert ro_resp.json()["status"] == "completed"
    assert len(ro_resp.json()["tool_calls"]) >= 2

    # 3. Sensitive run pauses in waiting_for_approval
    sens_resp = client.post(
        f"/api/v1/workspaces/{ws_id}/projects/{proj_id}/harness/runs",
        json={"objective": "Add Redis caching to the backend", "workspace_section": "infrastructure"},
        headers=headers,
    )
    assert sens_resp.status_code == 201
    run_id = sens_resp.json()["id"]
    assert sens_resp.json()["status"] == "waiting_for_approval"
    assert sens_resp.json()["pending_approval"]["tool"] == "modify_infrastructure_blueprint"

    # 4. Approve executes the infrastructure modification
    app_resp = client.post(
        f"/api/v1/workspaces/{ws_id}/projects/{proj_id}/harness/runs/{run_id}/approve",
        headers=headers,
    )
    assert app_resp.status_code == 200
    assert app_resp.json()["status"] == "completed"
    assert "Redis" in app_resp.json()["summary"]

    # 5. Cancel a waiting run
    cancel_seed = client.post(
        f"/api/v1/workspaces/{ws_id}/projects/{proj_id}/harness/runs",
        json={"objective": "Add load balancer", "workspace_section": "infrastructure"},
        headers=headers,
    ).json()["id"]
    can_resp = client.post(
        f"/api/v1/workspaces/{ws_id}/projects/{proj_id}/harness/runs/{cancel_seed}/cancel",
        headers=headers,
    )
    assert can_resp.status_code == 200
    assert can_resp.json()["status"] == "cancelled"
