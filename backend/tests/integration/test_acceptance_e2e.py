"""Integrated acceptance tests (Tests A-G) covering classification, Context Registry, MCP, and Auth."""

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
from fastapi.testclient import TestClient
from mcp.types import CallToolResult, TextContent
from sqlalchemy.orm import Session, sessionmaker

from mind.api.app import create_app
from mind.config import Settings, get_settings
from mind.domain.graph import NodeType, Provenance
from mind.domain.proposals import ActorType, CreateNodeOp
from mind.mcp.server import create_mcp_server
from mind.repositories.db import create_db_engine, create_session_factory
from mind.services.context_registry import ContextRegistryService
from mind.services.projects import ProjectService
from mind.services.proposals import ProposalService
from mind.services.workspaces import WorkspaceService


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


def _parse_mcp(raw: Any) -> tuple[dict[str, Any], bool]:
    if isinstance(raw, CallToolResult):
        first = raw.content[0]
        assert isinstance(first, TextContent)
        return json.loads(first.text), bool(raw.isError)
    first = raw[0] if not isinstance(raw, tuple) else raw[0][0]
    assert isinstance(first, TextContent)
    payload = json.loads(first.text)
    return payload, not payload.get("ok", False)


def test_acceptance_a_b_c_planning_endpoints(pg_factory: sessionmaker[Session]) -> None:
    """Tests A, B, C via FastAPI /api/v1/planning/generate."""
    settings = Settings(database_url=get_settings().test_database_url, enable_demo_auth=True)
    app = create_app(settings=settings, session_factory=pg_factory)
    client = TestClient(app)

    # Test A: Frontend-only portfolio
    resp_a = client.post(
        "/api/v1/planning/generate",
        json={
            "name": "Portfolio",
            "description": "Build a simple frontend-only portfolio website using React.",
            "enable_live_github": False,
        },
    )
    assert resp_a.status_code == 200
    data_a = resp_a.json()
    assert data_a["workspace_type"] == "frontend_application"
    assert all(n["node_type"] not in {"data_entity", "api_contract", "infrastructure"} for n in data_a["nodes"])

    # Test B: MERN task management with auth
    resp_b = client.post(
        "/api/v1/planning/generate",
        json={
            "name": "MERN Tasks",
            "description": "Build a MERN task management application with authentication.",
            "enable_live_github": False,
        },
    )
    assert resp_b.status_code == 200
    data_b = resp_b.json()
    assert data_b["workspace_type"] == "mern_application"
    keys_b = {n["key"] for n in data_b["nodes"]}
    assert {"fe-pages", "be-api", "auth-core", "db-schema", "qa-tests"}.issubset(keys_b)

    # Test C: Database schema design tool
    resp_c = client.post(
        "/api/v1/planning/generate",
        json={
            "name": "SchemaCraft",
            "description": "Build a database schema design tool.",
            "enable_live_github": False,
        },
    )
    assert resp_c.status_code == 200
    data_c = resp_c.json()
    assert data_c["workspace_type"] == "database_application"
    assert any(r["name"] == "drawdb-io/drawdb" for r in data_c["repository_references"])


def test_acceptance_d_e_f_context_and_mcp_workflow(pg_factory: sessionmaker[Session]) -> None:
    """Tests D, E, F: attach typed context, retrieve auth node via MCP, implement & report."""
    with pg_factory() as session:
        ws = WorkspaceService(session).create_workspace(name="Acceptance WS")
        proj = ProjectService(session).create_project(workspace_id=ws.id, name="MERN App")
        ws_id, proj_id = ws.id, proj.id

        prop_svc = ProposalService(session)
        prop, _ = prop_svc.create_proposal(
            workspace_id=ws_id,
            project_id=proj_id,
            base_revision=0,
            operations=[
                CreateNodeOp(
                    op="create_node",
                    key="AUTH-CORE",
                    type=NodeType.AUTH_RULE,
                    title="JWT Authentication",
                    data={"description": "Register, login, and JWT middleware"},
                    provenance=Provenance.HUMAN,
                ),
                CreateNodeOp(
                    op="create_node",
                    key="TASK-AUTH-1",
                    type=NodeType.TASK,
                    title="Implement JWT Login",
                    data={"description": "Build POST /api/auth/login", "acceptance_criteria": ["Returns JWT"]},
                    status="todo",
                    provenance=Provenance.HUMAN,
                ),
            ],
            rationale="Seed auth node and task",
            actor=ActorType.HUMAN,
            idempotency_key="acc-seed-1",
        )
        prop_svc.approve_proposal(
            workspace_id=ws_id,
            project_id=proj_id,
            proposal_id=prop.id,
            decided_by="architect",
        )

    mcp = create_mcp_server(session_factory=pg_factory, allowed_project_ids={str(proj_id)})
    ctx_res, is_err = _parse_mcp(
        asyncio.run(mcp.call_tool("get_project_context", {"project_id": str(proj_id)}))
    )
    assert is_err is False
    nodes_by_key = {n["key"]: n for n in ctx_res["data"]["nodes"]}
    auth_node_id = nodes_by_key["AUTH-CORE"]["id"]
    task_node_id = nodes_by_key["TASK-AUTH-1"]["id"]

    # Test D: Attach GitHub repo, selected component, spec, and MCP tool
    with pg_factory() as session:
        reg = ContextRegistryService(session)
        reg.attach_context(
            workspace_id=ws_id,
            project_id=proj_id,
            node_id=uuid.UUID(auth_node_id),
            attachment_type="github_repository",
            title="Express JWT Reference",
            external_ref="https://github.com/expressjs/express",
            metadata_payload={"owner": "expressjs", "repo": "express", "license": "MIT"},
        )
        reg.attach_context(
            workspace_id=ws_id,
            project_id=proj_id,
            node_id=uuid.UUID(auth_node_id),
            attachment_type="selected_repository_component",
            title="Auth Middleware",
            external_ref="https://github.com/expressjs/express/blob/master/lib/router/index.js",
            metadata_payload={"owner": "expressjs", "repo": "express", "path": "lib/router/index.js"},
        )
        reg.attach_context(
            workspace_id=ws_id,
            project_id=proj_id,
            node_id=uuid.UUID(auth_node_id),
            attachment_type="specification",
            title="JWT Spec",
            content="Sign access tokens with HS256 and 24h expiry.",
        )
        reg.attach_context(
            workspace_id=ws_id,
            project_id=proj_id,
            node_id=uuid.UUID(auth_node_id),
            attachment_type="mcp_tool_reference",
            title="Repo Inspector",
            external_ref="mind.get_node_context",
            metadata_payload={"tool_id": "mind.get_node_context", "available": True},
        )

    # Test E: Retrieve Authentication node via MCP
    auth_res, is_err = _parse_mcp(
        asyncio.run(
            mcp.call_tool("get_node_context", {"project_id": str(proj_id), "node_id": auth_node_id})
        )
    )
    assert is_err is False
    assert len(auth_res["data"]["attachment_references"]) == 3
    assert len(auth_res["data"]["associated_tools"]) == 1

    # Test F: Retrieve task & report implementation result
    task_res, is_err = _parse_mcp(
        asyncio.run(
            mcp.call_tool("get_implementation_task", {"project_id": str(proj_id), "task_id": task_node_id})
        )
    )
    assert is_err is False
    assert task_res["data"]["task"]["id"] == task_node_id

    rep_res, is_err = _parse_mcp(
        asyncio.run(
            mcp.call_tool(
                "report_implementation_result",
                {
                    "project_id": str(proj_id),
                    "task_id": task_node_id,
                    "idempotency_key": "acc-rep-1",
                    "outcome": "completed",
                    "commit_sha": "abc1234",
                    "files_changed": ["examples/mern-task-manager/backend/src/routes/auth.js"],
                    "tests": [{"command": "npm test", "result": "passed"}],
                },
            )
        )
    )
    assert is_err is False
    assert rep_res["data"]["task_status"] == "review"


def test_acceptance_g_demo_auth_and_logout(pg_factory: sessionmaker[Session]) -> None:
    """Test G: Demo login (MindDemo@2026), /me, logout, and 401 on unauthorized access."""
    settings = Settings(database_url=get_settings().test_database_url, enable_demo_auth=True)
    app = create_app(settings=settings, session_factory=pg_factory)
    client = TestClient(app)

    assert client.get("/api/v1/auth/me").status_code == 401

    login_resp = client.post(
        "/api/v1/auth/login",
        json={"email": "demo@mind.local", "password": "MindDemo@2026", "remember": True},
    )
    assert login_resp.status_code == 200
    assert login_resp.json()["is_demo"] is True

    me_resp = client.get("/api/v1/auth/me")
    assert me_resp.status_code == 200
    assert me_resp.json()["email"] == "demo@mind.local"

    logout_resp = client.post("/api/v1/auth/logout")
    assert logout_resp.status_code == 204
    assert client.get("/api/v1/auth/me").status_code == 401
