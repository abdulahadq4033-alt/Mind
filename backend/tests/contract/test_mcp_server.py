"""Contract tests for Mind's 5 stdio MCP tools and cross-agent handoff."""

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

from mind.cli.app import run_cli
from mind.config import get_settings
from mind.mcp.server import create_mcp_server
from mind.repositories.db import create_db_engine, create_session_factory
from mind.services.projects import ProjectService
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


def _parse_result(raw: Any) -> tuple[dict[str, Any], bool]:
    # FastMCP.call_tool may return CallToolResult or (content, meta) depending on version.
    if isinstance(raw, CallToolResult):
        first = raw.content[0]
        assert isinstance(first, TextContent)
        return json.loads(first.text), bool(raw.isError)
    if isinstance(raw, tuple):
        content_list = raw[0]
        first = content_list[0]
        assert isinstance(first, TextContent)
        payload = json.loads(first.text)
        return payload, not payload.get("ok", False)
    first = raw[0]
    assert isinstance(first, TextContent)
    payload = json.loads(first.text)
    return payload, not payload.get("ok", False)


def test_mcp_tool_surface_and_cross_agent_workflow(pg_factory: sessionmaker[Session]) -> None:
    """Verify all 5 MCP tools, allow-list, error codes, and cross-agent handoff."""
    with pg_factory() as session:
        ws = WorkspaceService(session).create_workspace(name="MCP WS")
        allowed_proj = ProjectService(session).create_project(
            workspace_id=ws.id, name="Allowed Project"
        )
        blocked_proj = ProjectService(session).create_project(
            workspace_id=ws.id, name="Blocked Project"
        )
        ws_id, allowed_id, blocked_id = ws.id, allowed_proj.id, blocked_proj.id

    mcp = create_mcp_server(
        session_factory=pg_factory,
        allowed_project_ids={str(allowed_id)},
    )

    tools = asyncio.run(mcp.list_tools())
    tool_names = {t.name for t in tools}
    assert tool_names == {
        "get_project_context",
        "get_implementation_task",
        "propose_architecture_change",
        "check_architecture_impact",
        "report_implementation_result",
    }

    # 1. Disallowed project returns FORBIDDEN_PROJECT.
    forbidden_res, is_err = _parse_result(
        asyncio.run(mcp.call_tool("get_project_context", {"project_id": str(blocked_id)}))
    )
    assert is_err is True
    assert forbidden_res["error"]["code"] == "FORBIDDEN_PROJECT"

    # 2. Agent 1 proposes initial graph (entity + API + task + blocked task).
    prop_res, is_err = _parse_result(
        asyncio.run(
            mcp.call_tool(
                "propose_architecture_change",
                {
                    "project_id": str(allowed_id),
                    "base_revision": 0,
                    "rationale": "Seed initial architecture and tasks",
                    "idempotency_key": "mcp-seed-1",
                    "operations": [
                        {
                            "op": "add_node",
                            "payload": {
                                "key": "ENT-USER",
                                "type": "data_entity",
                                "title": "user",
                                "data": {"fields": ["id: uuid"]},
                            },
                        },
                        {
                            "op": "add_node",
                            "payload": {
                                "key": "API-USER",
                                "type": "api_contract",
                                "title": "GET /users",
                                "data": {"method": "GET", "path": "/users"},
                            },
                        },
                        {
                            "op": "add_edge",
                            "payload": {
                                "source_key": "API-USER",
                                "target_key": "ENT-USER",
                                "type": "depends_on",
                            },
                        },
                        {
                            "op": "add_node",
                            "payload": {
                                "key": "TASK-1",
                                "type": "task",
                                "title": "Implement GET /users",
                                "data": {
                                    "acceptance_criteria": ["Returns 200"],
                                    "allowed_paths": ["backend/src/mind/api/"],
                                },
                            },
                        },
                        {
                            "op": "add_node",
                            "payload": {
                                "key": "TASK-2",
                                "type": "task",
                                "title": "Dependent task",
                            },
                        },
                        {
                            "op": "add_edge",
                            "payload": {
                                "source_key": "TASK-2",
                                "target_key": "TASK-1",
                                "type": "depends_on",
                            },
                        },
                    ],
                },
            )
        )
    )
    assert is_err is False
    assert prop_res["data"]["status"] == "pending"
    prop_id = prop_res["data"]["proposal_id"]

    # Pending proposal must NOT appear in get_project_context.
    ctx_before, _ = _parse_result(
        asyncio.run(mcp.call_tool("get_project_context", {"project_id": str(allowed_id)}))
    )
    assert ctx_before["data"]["nodes"] == []

    # 3. Human approves via CLI (P-002).
    assert (
        run_cli(
            [
                "proposals",
                "approve",
                "--workspace-id",
                str(ws_id),
                "--project-id",
                str(allowed_id),
                "--proposal-id",
                prop_id,
                "--decided-by",
                "abdul",
            ],
            session_factory=pg_factory,
        )
        == 0
    )

    # 4. Agent 2 reads approved context & picks up TASK-1.
    ctx_after, _ = _parse_result(
        asyncio.run(mcp.call_tool("get_project_context", {"project_id": str(allowed_id)}))
    )
    assert ctx_after["revision"] == 1
    assert len(ctx_after["data"]["nodes"]) == 4

    task_res, _ = _parse_result(
        asyncio.run(mcp.call_tool("get_implementation_task", {"project_id": str(allowed_id)}))
    )
    assert task_res["data"]["task"]["key"] == "TASK-1"
    task1_id = task_res["data"]["task"]["id"]

    # TASK-2 depends on TASK-1 (not done), so requesting it directly returns TASK_BLOCKED.
    task2_node = next(n for n in ctx_after["data"]["nodes"] if n["key"] == "TASK-2")
    blocked_res, is_err = _parse_result(
        asyncio.run(
            mcp.call_tool(
                "get_implementation_task",
                {"project_id": str(allowed_id), "task_id": task2_node["id"]},
            )
        )
    )
    assert is_err is True
    assert blocked_res["error"]["code"] == "TASK_BLOCKED"

    # 5. check_architecture_impact previews ENT-USER -> API-USER.
    ent_node = next(n for n in ctx_after["data"]["nodes"] if n["key"] == "ENT-USER")
    impact_res, is_err = _parse_result(
        asyncio.run(
            mcp.call_tool(
                "check_architecture_impact",
                {
                    "project_id": str(allowed_id),
                    "base_revision": 1,
                    "node_ids": [ent_node["id"]],
                },
            )
        )
    )
    assert is_err is False
    assert impact_res["data"]["affected"][0]["node_key"] == "API-USER"

    # 6. report_implementation_result moves TASK-1 to review (never done).
    bad_rep, is_err = _parse_result(
        asyncio.run(
            mcp.call_tool(
                "report_implementation_result",
                {
                    "project_id": str(allowed_id),
                    "task_id": task1_id,
                    "idempotency_key": "rep-bad",
                    "outcome": "completed",
                    "tests": [],
                },
            )
        )
    )
    assert is_err is True
    assert bad_rep["error"]["code"] == "VALIDATION_ERROR"

    ok_rep, is_err = _parse_result(
        asyncio.run(
            mcp.call_tool(
                "report_implementation_result",
                {
                    "project_id": str(allowed_id),
                    "task_id": task1_id,
                    "idempotency_key": "rep-ok",
                    "outcome": "completed",
                    "commit_sha": "deadbeef",
                    "files_changed": ["backend/src/mind/api/users.py"],
                    "tests": [{"command": "pytest", "result": "passed"}],
                },
            )
        )
    )
    assert is_err is False
    assert ok_rep["data"]["task_status"] == "review"

    # 7. Stale base_revision returns STALE_REVISION; unknown UUID returns NOT_FOUND.
    stale_res, is_err = _parse_result(
        asyncio.run(
            mcp.call_tool(
                "check_architecture_impact",
                {
                    "project_id": str(allowed_id),
                    "base_revision": 0,
                    "node_ids": [ent_node["id"]],
                },
            )
        )
    )
    assert is_err is True
    assert stale_res["error"]["code"] == "STALE_REVISION"

    not_found_res, is_err = _parse_result(
        asyncio.run(
            mcp.call_tool(
                "get_implementation_task",
                {"project_id": str(allowed_id), "task_id": str(uuid.uuid4())},
            )
        )
    )
    assert is_err is True
    assert not_found_res["error"]["code"] == "NOT_FOUND"
