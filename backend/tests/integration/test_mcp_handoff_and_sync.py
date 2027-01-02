"""Regression tests for workspace_state sync, GitHub/design MCP handoff, and access control."""

from __future__ import annotations

import asyncio
import json
import os
import uuid
from collections.abc import Generator
from pathlib import Path
from typing import Any

import pytest
from alembic import command
from alembic.config import Config
from mcp.types import CallToolResult, TextContent
from sqlalchemy.orm import Session, sessionmaker

from mind.config import get_settings
from mind.mcp.server import create_mcp_server
from mind.repositories.db import create_db_engine, create_session_factory
from mind.repositories.models import DesignRecordModel, User, Workspace
from mind.services.projects import ProjectService
from mind.services.workspace_sync import WorkspaceStateSyncService
from mind.services.workspaces import WorkspaceService


@pytest.fixture(scope="module")
def pg_factory() -> Generator[sessionmaker[Session], None, None]:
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


def _parse_result(raw: Any) -> tuple[dict[str, Any], bool]:
    if isinstance(raw, CallToolResult):
        first = raw.content[0]
        assert isinstance(first, TextContent)
        return json.loads(first.text), bool(raw.isError)
    if isinstance(raw, tuple):
        first = raw[0][0]
        assert isinstance(first, TextContent)
        payload = json.loads(first.text)
        return payload, not payload.get("ok", False)
    first = raw[0]
    assert isinstance(first, TextContent)
    payload = json.loads(first.text)
    return payload, not payload.get("ok", False)


def test_workspace_sync_github_design_and_mcp_handoff(pg_factory: sessionmaker[Session]) -> None:
    """Verify workspace_state syncs to relational tables and reaches MCP tools."""
    with pg_factory() as session:
        user = User(
            email=f"sync-{uuid.uuid4().hex[:8]}@example.com",
            password_hash="test-hash",
            name="Sync Tester",
        )
        session.add(user)
        session.flush()
        ws = WorkspaceService(session).create_workspace(
            name=f"Sync Test {uuid.uuid4().hex[:6]}", owner_id=user.id
        )
        workspace_state = {
            "items": [
                {
                    "id": "fe-pages",
                    "kind": "node",
                    "type": "frontend",
                    "name": "Pages & Routing",
                    "description": "Expense tracker views",
                },
                {
                    "id": "be-api",
                    "kind": "node",
                    "type": "api",
                    "name": "REST API",
                    "description": "FastAPI endpoints",
                },
            ],
            "edges": [
                {"id": "e1", "from": "fe-pages", "to": "be-api", "label": "depends_on"},
            ],
            "plan": {
                "endpoints": [{"method": "GET", "path": "/api/expenses", "purpose": "List expenses"}],
                "tables": [{"name": "expenses", "fields": ["id", "title", "amount"]}],
            },
            "planning": {
                "category": "fullstack_application",
                "architectureSummary": "React + FastAPI expense tracker",
                "technologies": ["React + Vite", "FastAPI"],
                "understanding": {"summary": "Personal expense tracker"},
            },
            "workspaces": [
                {"id": "frontend", "title": "Frontend", "type": "frontend", "description": "UI"}
            ],
            "openSourceIntegrations": [
                {
                    "id": "osi-itemform",
                    "repository": {
                        "owner": "GabrielLiima",
                        "repo": "expense-tracker",
                        "fullName": "GabrielLiima/expense-tracker",
                        "url": "https://github.com/GabrielLiima/expense-tracker",
                        "branch": "main",
                        "commitSha": "5b495d7466bff325e86d4356b3ddeef60c4aa8e7",
                    },
                    "license": {"name": "MIT License", "spdx": "MIT", "state": "attribution-required"},
                    "selected": [
                        {
                            "name": "ItemForm.js",
                            "path": "src/components/items/ItemForm.js",
                            "type": "file",
                        }
                    ],
                    "requirements": {"packages": ["npm install react@^17.0.2"], "envVars": [], "config": []},
                    "files": [
                        {
                            "sourcePath": "src/components/items/ItemForm.js",
                            "targetPath": "integrations/gabrielliima-expense-tracker/src/components/items/ItemForm.js",
                            "bytes": 42,
                            "lines": 2,
                            "truncated": False,
                            "content": "import Card from '../UI/Card';\nexport default function ItemForm() {}",
                        },
                        {
                            "sourcePath": "src/components/UI/Card.js",
                            "targetPath": "integrations/gabrielliima-expense-tracker/src/components/UI/Card.js",
                            "bytes": 32,
                            "lines": 1,
                            "truncated": False,
                            "content": "export default function Card() {}",
                        },
                    ],
                }
            ],
        }
        project = ProjectService(session).create_project(
            workspace_id=ws.id,
            name="Sync E2E Project",
            description="Test project",
            workspace_state=workspace_state,
        )
        ws_row = session.get(Workspace, ws.id)
        assert ws_row is not None
        session.add(
            DesignRecordModel(
                project_id=project.id,
                owner_id=ws_row.owner_id,
                name="Polar.sh Spec",
                kind="reference",
                archived=False,
                spec_payload={"palette": {"background": "#0b0b0d"}},
            )
        )
        session.commit()
        project_id = project.id
        workspace_id = ws.id

    # Idempotent backfill check
    with pg_factory() as session:
        proj = ProjectService(session).get_project(workspace_id=workspace_id, project_id=project_id)
        res = WorkspaceStateSyncService(session).sync_project(proj)
        assert res["nodes"] == 0
        assert res["edges"] == 0
        assert res["plans"] == 0
        assert res["integrations"] == 0

    mcp = create_mcp_server(session_factory=pg_factory, allowed_project_ids={str(project_id)})

    async def _run() -> None:
        # 1. get_project_context
        ctx_raw = await mcp.call_tool("get_project_context", {"project_id": str(project_id)})
        ctx_body, ctx_err = _parse_result(ctx_raw)
        assert not ctx_err
        assert ctx_body["ok"] is True
        assert ctx_body["revision"] >= 1
        assert len(ctx_body["data"]["nodes"]) == 2
        assert len(ctx_body["data"]["edges"]) == 1
        assert ctx_body["data"]["project_plan"]["name"] == "Sync E2E Project"
        assert ctx_body["data"]["github_integrations"]["count"] == 1
        assert ctx_body["data"]["design_context"]["has_design_context"] is True
        assert ctx_body["data"]["indexing_status"]["indexed"] is False
        assert ctx_body["data"]["indexing_status"]["indexed_file_count"] == 0

        # 2. list_github_integrations & get_github_integration
        list_raw = await mcp.call_tool("list_github_integrations", {"project_id": str(project_id)})
        list_body, list_err = _parse_result(list_raw)
        assert not list_err
        assert list_body["data"]["count"] == 1
        assert list_body["data"]["integrations"][0]["repository"]["commit_sha"].startswith("5b495d7")

        gh_raw = await mcp.call_tool("get_github_integration", {"project_id": str(project_id)})
        gh_body, gh_err = _parse_result(gh_raw)
        assert not gh_err
        paths = [f["sourcePath"] for f in gh_body["data"]["files"]]
        assert "src/components/items/ItemForm.js" in paths
        assert "src/components/UI/Card.js" in paths
        assert "ItemForm" in gh_body["data"]["files"][0]["content"]
        assert gh_body["data"]["license"]["spdx"] == "MIT"

        # 3. get_design_context
        des_raw = await mcp.call_tool("get_design_context", {"project_id": str(project_id)})
        des_body, des_err = _parse_result(des_raw)
        assert not des_err
        assert des_body["data"]["has_design_context"] is True
        tokens = des_body["data"]["designs"][0]["spec"]["tokens"]
        assert any(t["name"] == "background" and t["value"] == "#0b0b0d" for t in tokens)

        # 4. Forbidden project access restriction
        other_id = str(uuid.uuid4())
        forb_raw = await mcp.call_tool("get_project_context", {"project_id": other_id})
        forb_body, forb_err = _parse_result(forb_raw)
        assert forb_err
        assert forb_body["error"]["code"] == "FORBIDDEN_PROJECT"

    asyncio.run(_run())

    # 5. Browser update_project -> immediately visible via MCP
    with pg_factory() as session:
        proj = ProjectService(session).get_project(workspace_id=workspace_id, project_id=project_id)
        updated_state = dict(proj.workspace_state or {})
        updated_state["items"] = [
            *updated_state["items"],
            {
                "id": "db-postgres",
                "kind": "node",
                "type": "database",
                "name": "PostgreSQL",
                "description": "Primary store",
            },
        ]
        ProjectService(session).update_project(
            workspace_id=workspace_id,
            project_id=project_id,
            workspace_state=updated_state,
        )

    async def _verify_update() -> None:
        ctx_raw = await mcp.call_tool("get_project_context", {"project_id": str(project_id)})
        ctx_body, _ = _parse_result(ctx_raw)
        keys = {n["key"] for n in ctx_body["data"]["nodes"]}
        assert "db-postgres" in keys

    asyncio.run(_verify_update())
