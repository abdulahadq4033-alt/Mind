"""Contract tests for NLP project planning, persistence, versioning, replanning, and MCP."""

from __future__ import annotations

import asyncio
import json
import os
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
from mind.mcp.server import create_mcp_server
from mind.repositories.db import create_db_engine, create_session_factory

RAG_DESCRIPTION = (
    "I want to build a medical document intelligence platform that allows hospitals "
    "to upload medical documents, extract information, perform semantic searches, and "
    "retrieve answers using RAG. It should support authentication, multiple users, "
    "document storage and locally hosted language models."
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


def _parse_mcp(raw: Any) -> tuple[dict[str, Any], bool]:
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


def test_plan_preview_without_provider_is_project_specific(
    pg_factory: sessionmaker[Session],
) -> None:
    """Preview works with no AI provider and returns a validated RAG plan."""
    app = create_app(
        Settings(environment="test", groq_api_key=None, local_model_url=None),
        session_factory=pg_factory,
    )
    with TestClient(app) as client:
        response = client.post(
            "/api/v1/planning/plan",
            json={
                "description": RAG_DESCRIPTION,
                "name": "Medical Docs",
                "enable_live_github": False,
            },
        )
        assert response.status_code == 200, response.text
        body = response.json()
        assert body["workspace_type"] == "rag_application"
        assert body["validation"]["valid"] is True
        assert body["plan"]["category"] == "rag_application"
        names = {
            rec["name"].lower()
            for rec in body["plan"]["tech_stack"]["recommendations"]
            if rec["status"] not in {"rejected", "replaced"}
        }
        assert "pgvector" in names
        assert "ollama" in names
        assert body["classification"]["project_category"] == "rag_application"
        module_ids = {m["id"] for m in body["workspace_definition"]["modules"]}
        assert {"document-processing", "ai-rag", "auth"}.issubset(module_ids)


def test_project_plan_versioning_replanning_and_stack_decisions(
    pg_factory: sessionmaker[Session],
) -> None:
    """Plan generation persists v1; replan preview/apply and stack edits create new versions."""
    app = create_app(
        Settings(environment="test", groq_api_key=None, local_model_url=None),
        session_factory=pg_factory,
    )
    from tests.contract.conftest import authenticate_test_client

    with TestClient(app) as client:
        authenticate_test_client(client)
        ws = client.post("/api/v1/workspaces", json={"name": "Planning WS"}).json()
        proj = client.post(
            f"/api/v1/workspaces/{ws['id']}/projects", json={"name": "Medical Docs"}
        ).json()
        base = f"/api/v1/workspaces/{ws['id']}/projects/{proj['id']}/planning"

        # Generate and persist version 1.
        generated = client.post(
            f"{base}/plan",
            json={
                "description": RAG_DESCRIPTION,
                "name": "Medical Docs",
                "enable_live_github": False,
            },
        )
        assert generated.status_code == 201, generated.text
        v1 = generated.json()
        assert v1["version"] == 1
        assert v1["plan"]["validation"]["valid"] is True
        assert any(entity["name"] == "documents" for entity in v1["plan"]["database"]["entities"])

        latest = client.get(f"{base}/plan")
        assert latest.status_code == 200
        assert latest.json()["version"] == 1
        versions = client.get(f"{base}/plan/versions")
        assert versions.status_code == 200
        assert [entry["version"] for entry in versions.json()] == [1]
        fetched = client.get(f"{base}/plan/versions/1")
        assert fetched.status_code == 200
        assert fetched.json()["id"] == v1["id"]

        project_after_v1 = client.get(f"/api/v1/workspaces/{ws['id']}/projects/{proj['id']}")
        assert project_after_v1.status_code == 200
        project_body = project_after_v1.json()
        assert project_body["category"] == "rag_application"
        state = project_body["workspace_state"]
        assert state["planning"]["category"] == "rag_application"
        assert state["workspaces"]
        assert state["planning"]["planVersion"] == 1
        assert any(item.get("kind") == "node" for item in state["items"])

        # Replan preview must not persist a new version or alter the workspace.
        change = "Add real-time notifications and support multiple organisations."
        preview = client.post(
            f"{base}/plan/replan", json={"change_request": change, "apply": False}
        )
        assert preview.status_code == 200, preview.text
        preview_body = preview.json()
        assert preview_body["applied"] is False
        assert preview_body["version"] is None
        impact = preview_body["impact"]
        assert impact["added_nodes"]
        assert impact["added_entities"]
        assert impact["added_tasks"]
        assert "notifications" in {e["name"] for e in preview_body["plan"]["database"]["entities"]}
        assert "organisations" in {e["name"] for e in preview_body["plan"]["database"]["entities"]}
        assert client.get(f"{base}/plan").json()["version"] == 1

        # Applying the replan creates immutable version 2 and updates the workspace.
        applied = client.post(f"{base}/plan/replan", json={"change_request": change, "apply": True})
        assert applied.status_code == 200, applied.text
        applied_body = applied.json()
        assert applied_body["applied"] is True
        assert applied_body["version"]["version"] == 2
        assert applied_body["version"]["parent_version"] == 1
        v2_entities = {e["name"] for e in applied_body["version"]["plan"]["database"]["entities"]}
        assert {"notifications", "organisations", "memberships"}.issubset(v2_entities)
        v1_reread = client.get(f"{base}/plan/versions/1").json()
        assert "notifications" not in {e["name"] for e in v1_reread["plan"]["database"]["entities"]}
        project_after_v2 = client.get(f"/api/v1/workspaces/{ws['id']}/projects/{proj['id']}").json()
        v2_keys = {
            item.get("id")
            for item in project_after_v2["workspace_state"]["items"]
            if item.get("kind") == "node"
        }
        assert {"be-notifications", "be-tenancy"}.issubset(v2_keys)

        # Replace a stack recommendation and verify a new version with history.
        current = client.get(f"{base}/plan").json()["plan"]
        backend_rec = next(
            rec
            for rec in current["tech_stack"]["recommendations"]
            if rec["category"] == "backend" and rec["status"] == "recommended"
        )
        replacement = backend_rec["alternatives"][0]["name"]
        replaced = client.post(
            f"{base}/plan/stack-decisions",
            json={
                "decisions": [
                    {
                        "category": "backend",
                        "name": backend_rec["name"],
                        "decision": "replace",
                        "replacement_name": replacement,
                        "reason": "Team standardises on this framework.",
                    }
                ],
                "apply": True,
            },
        )
        assert replaced.status_code == 200, replaced.text
        replaced_body = replaced.json()
        assert replaced_body["version"]["version"] == 3
        recs = replaced_body["plan"]["tech_stack"]["recommendations"]
        old = next(rec for rec in recs if rec["name"] == backend_rec["name"])
        assert old["status"] == "replaced"
        new = next(rec for rec in recs if rec["replaced_from"] == backend_rec["name"])
        assert new["name"] == replacement
        assert new["status"] == "accepted"
        assert replaced_body["plan"]["tech_stack"]["compatibility"]["compatible"] is True
        assert any(
            entry.get("replacement_name") == replacement
            for entry in replaced_body["plan"]["tech_stack"]["decision_history"]
        )

        # Rejecting the database recommendation recalculates compatibility.
        db_rec = next(rec for rec in recs if rec["category"] == "database")
        incompatible = client.post(
            f"{base}/plan/stack-decisions",
            json={
                "decisions": [
                    {
                        "category": "database",
                        "name": db_rec["name"],
                        "decision": "reject",
                        "reason": "No persistence layer needed in this experiment.",
                    }
                ],
                "apply": True,
            },
        )
        assert incompatible.status_code == 422, incompatible.text
        error = incompatible.json()["error"]
        assert error["code"] == "validation_failed"
        assert any("database" in issue.lower() for issue in error["details"]["issues"])
        # Invalid stacks are never persisted: latest stays at valid version 3.
        assert [entry["version"] for entry in client.get(f"{base}/plan/versions").json()] == [
            3,
            2,
            1,
        ]
        latest_valid = client.get(f"{base}/plan").json()
        assert latest_valid["version"] == 3
        assert latest_valid["plan"]["validation"]["valid"] is True
        assert latest_valid["plan"]["tech_stack"]["compatibility"]["compatible"] is True

    # MCP agents read the same versioned plan and workspace context.
    mcp = create_mcp_server(session_factory=pg_factory, allowed_project_ids={proj["id"]})
    plan_res, is_err = _parse_mcp(
        asyncio.run(mcp.call_tool("get_project_plan", {"project_id": proj["id"]}))
    )
    assert is_err is False
    assert plan_res["data"]["version"] == 3
    assert plan_res["data"]["category"] == "rag_application"
    assert plan_res["data"]["requirements"]
    assert plan_res["data"]["tech_stack"]["recommendations"]
    assert plan_res["data"]["tasks"]
    assert plan_res["data"]["workspace_modules"]
    assert plan_res["data"]["database"]["entities"]

    ctx_res, is_err = _parse_mcp(
        asyncio.run(mcp.call_tool("get_project_context", {"project_id": proj["id"]}))
    )
    assert is_err is False
    assert ctx_res["data"]["project_plan"]["version"] == 3
    assert ctx_res["data"]["project_plan"]["tech_stack"] == plan_res["data"]["tech_stack"]
