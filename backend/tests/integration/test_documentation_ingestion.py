"""Integration tests for project documentation ingestion and central context proposals."""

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
from mind.repositories.models import ContextAttachment, Project
from sqlalchemy import select


@pytest.fixture(scope="module")
def pg_factory() -> Generator[sessionmaker[Session], None, None]:
    """Ensure mind_test is migrated to head and yield a session factory."""
    settings = get_settings()
    backend_dir = Path(__file__).resolve().parents[2]
    alembic_cfg = Config(str(backend_dir / "alembic.ini"))
    alembic_cfg.set_main_option("script_location", str(backend_dir / "migrations"))

    previous = os.environ.get("DATABASE_URL")
    os.environ["DATABASE_URL"] = settings.test_database_url
    try:
        command.upgrade(alembic_cfg, "head")
        engine = create_db_engine(settings.test_database_url)
        try:
            yield create_session_factory(engine)
        finally:
            engine.dispose()
    finally:
        if previous is None:
            os.environ.pop("DATABASE_URL", None)
        else:
            os.environ["DATABASE_URL"] = previous


def _register_and_create_project(client: TestClient) -> tuple[str, str, dict[str, str]]:
    demo = client.post("/api/v1/auth/demo")
    assert demo.status_code == 200, demo.text
    csrf = client.cookies.get("mind_csrf") or ""
    headers = {"X-CSRF-Token": csrf}
    ws_id = client.get("/api/v1/workspaces").json()["items"][0]["id"]
    proj = client.post(
        f"/api/v1/workspaces/{ws_id}/projects",
        json={"name": f"Doc Test {uuid.uuid4().hex[:6]}", "description": "Testing documentation ingestion"},
        headers=headers,
    )
    assert proj.status_code == 201, proj.text
    return ws_id, proj.json()["id"], headers


def test_documentation_upload_validation_and_approval_flow(
    pg_factory: sessionmaker[Session],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("MIND_DOCUMENT_STORAGE_DIR", str(tmp_path))
    settings = get_settings()
    app = create_app(
        Settings(database_url=settings.test_database_url, environment="test", enable_demo_auth=True),
        session_factory=pg_factory,
    )
    with TestClient(app) as client:
        ws_id, proj_id, headers = _register_and_create_project(client)
        base = f"/api/v1/workspaces/{ws_id}/projects/{proj_id}/documents"

        # 1. Unsupported extension rejected
        bad_ext = client.post(
            f"{base}/upload",
            files={"file": ("malware.exe", b"MZ...", "application/octet-stream")},
            headers=headers,
        )
        assert bad_ext.status_code == 422

        # 2. Empty file rejected
        empty_res = client.post(
            f"{base}/upload",
            files={"file": ("empty.md", b"", "text/markdown")},
            headers=headers,
        )
        assert empty_res.status_code == 422

        # 3. Valid Markdown upload succeeds and creates pending proposal
        spec_md = (
            "# Security & Authentication\n"
            "- Support Google OAuth 2.0 login and JWT session tokens\n"
            "# Database\n"
            "- Table `oauth_accounts` stores provider and subject IDs\n"
            "# API\n"
            "- POST /api/v1/auth/oauth/google\n"
            "# Components\n"
            "- Notification Service: handles email and webhook alerts\n"
        ).encode("utf-8")

        up = client.post(
            f"{base}/upload",
            files={"file": ("oauth-spec.md", spec_md, "text/markdown")},
            headers=headers,
        )
        assert up.status_code == 201, up.text
        body = up.json()
        doc = body["document"]
        prop = body["proposal"]
        assert doc["filename"] == "oauth-spec.md"
        assert doc["ingestion_status"] == "processed"
        assert doc["version"] == 1
        assert prop is not None
        assert prop["status"] == "pending"
        assert "security" in prop["impact_analysis"]["affected_workspaces"]

        # 4. Duplicate upload rejected
        dup = client.post(
            f"{base}/upload",
            files={"file": ("oauth-spec.md", spec_md, "text/markdown")},
            headers=headers,
        )
        assert dup.status_code == 422

        # 5. Reprocess increments version and creates new proposal
        reproc = client.post(f"{base}/{doc['id']}/reprocess", headers=headers)
        assert reproc.status_code == 200, reproc.text
        assert reproc.json()["document"]["version"] == 2
        prop_v2 = reproc.json()["proposal"]
        assert prop_v2 is not None

        # 6. Reject v1 proposal leaves project workspace_state untouched
        rej = client.post(f"{base}/proposals/{prop['id']}/reject", headers=headers)
        assert rej.status_code == 200
        assert rej.json()["proposal"]["status"] == "rejected"

        # 7. Approve v2 proposal updates central Project.workspace_state + ContextAttachment
        app_res = client.post(f"{base}/proposals/{prop_v2['id']}/approve", json={}, headers=headers)
        assert app_res.status_code == 200, app_res.text
        assert app_res.json()["proposal"]["status"] == "approved"
        assert len(app_res.json()["proposal"]["applied_items"]) > 0

        with pg_factory() as session:
            proj_row = session.get(Project, uuid.UUID(proj_id))
            assert proj_row is not None
            plan = (proj_row.workspace_state or {}).get("plan") or {}
            assert any("oauth" in str(s).lower() for s in (plan.get("security") or []))
            assert any(e.get("path") == "/api/v1/auth/oauth/google" for e in (plan.get("endpoints") or []))
            assert any("oauth-spec.md" in str(d.get("title", "")) for d in (plan.get("docs") or []))

        # 8. Delete document removes it cleanly
        del_res = client.delete(f"{base}/{doc['id']}", headers=headers)
        assert del_res.status_code == 204
        listed = client.get(base).json()
        assert listed["documents"] == []
