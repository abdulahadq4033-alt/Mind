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


def test_mcp_tool_surface_and_cross_agent_workflow(
    pg_factory: sessionmaker[Session], monkeypatch: pytest.MonkeyPatch
) -> None:
    """Verify all MCP tools, allow-list, error codes, and cross-agent handoff."""
    from mind.services.context_retrieval import ContextRetrievalService

    def _embed(texts: list[str]) -> list[list[float]]:
        vectors = []
        for text in texts:
            low = text.lower()
            if "uuid" in low or "user" in low:
                vectors.append([1.0, 0.0])
            else:
                vectors.append([0.0, 1.0])
        return vectors

    monkeypatch.setattr(
        ContextRetrievalService, "_encode_query", lambda self, query: [1.0, 0.0]
    )
    monkeypatch.setattr(
        ContextRetrievalService, "_embed_texts", lambda self, texts: _embed(texts)
    )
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
        "get_project_plan",
        "retrieve_project_context",
        "get_implementation_task",
        "propose_architecture_change",
        "check_architecture_impact",
        "report_implementation_result",
        "propose_workspace_action",
        "get_node_context",
        "search_project_context",
        "get_context_attachment",
        "list_node_tools",
        "check_tool_requirements",
        "request_context_update",
        "get_intelligence_summary",
        "get_infrastructure_blueprint",
        "list_infrastructure_components",
        "get_infrastructure_dependencies",
        "generate_infrastructure_config",
        "list_github_integrations",
        "get_github_integration",
        "get_design_context",
        "list_designs",
        "get_page_specification",
        "get_component_specification",
        "get_design_tokens",
        "list_design_assets",
        "get_design_integration",
        "report_design_implementation",
    }

    prompts = asyncio.run(mcp.list_prompts())
    assert len(prompts) == 5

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
    assert ctx_after["data"]["project_id"] == str(allowed_id)
    assert ctx_after["data"]["graph_revision"] == 1
    assert len(ctx_after["data"]["node_ids"]) == 4
    assert ctx_after["data"]["citations"]
    assert ctx_after["data"]["uncertainty"]["notes"]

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

    # 8. Context Registry: attach spec, tool, and human_only note; verify MCP retrieval & permissions.
    from mind.services.context_registry import ContextRegistryService

    with pg_factory() as session:
        reg = ContextRegistryService(session)
        spec_att = reg.attach_context(
            workspace_id=ws_id,
            project_id=allowed_id,
            node_id=uuid.UUID(ent_node["id"]),
            attachment_type="specification",
            title="User Schema Spec",
            content="id UUID PK, email TEXT UNIQUE",
        )
        reg.attach_context(
            workspace_id=ws_id,
            project_id=allowed_id,
            node_id=uuid.UUID(ent_node["id"]),
            attachment_type="mcp_tool_reference",
            title="DB Inspector",
            content="Inspects database tables",
            external_ref="postgres.inspect",
            metadata_payload={
                "tool_id": "postgres.inspect",
                "required_permissions": ["db:read"],
                "confirmation_required": False,
                "available": True,
            },
        )
        private_att = reg.attach_context(
            workspace_id=ws_id,
            project_id=allowed_id,
            node_id=uuid.UUID(ent_node["id"]),
            attachment_type="specification",
            title="Private Admin Note",
            content="Human-only note",
            permission_scope="human_only",
        )
        spec_id, private_id = str(spec_att.id), str(private_att.id)

    node_ctx_res, is_err = _parse_result(
        asyncio.run(
            mcp.call_tool(
                "get_node_context",
                {"project_id": str(allowed_id), "node_id": ent_node["id"]},
            )
        )
    )
    assert is_err is False
    assert len(node_ctx_res["data"]["attachment_references"]) == 1
    assert node_ctx_res["data"]["attachment_references"][0]["id"] == spec_id
    assert len(node_ctx_res["data"]["associated_tools"]) == 1

    search_res, is_err = _parse_result(
        asyncio.run(
            mcp.call_tool(
                "search_project_context",
                {"project_id": str(allowed_id), "query": "UUID PK"},
            )
        )
    )
    assert is_err is False
    assert search_res["data"]["total_matches"] == 1
    assert search_res["data"]["results"][0]["id"] == spec_id
    assert search_res["data"]["project_id"] == str(allowed_id)
    assert search_res["data"]["graph_revision"] == 1
    assert search_res["data"]["citations"]
    assert search_res["data"]["uncertainty"]["notes"]

    retrieval_res, is_err = _parse_result(
        asyncio.run(
            mcp.call_tool(
                "retrieve_project_context",
                {
                    "project_id": str(allowed_id),
                    "query": "UUID user schema",
                    "expected_revision": 1,
                },
            )
        )
    )
    assert is_err is False
    assert retrieval_res["data"]["project_id"] == str(allowed_id)
    assert retrieval_res["data"]["graph_revision"] == 1
    assert "node_ids" in retrieval_res["data"]
    assert "edge_ids" in retrieval_res["data"]
    assert retrieval_res["data"]["citations"]
    assert retrieval_res["data"]["uncertainty"]["notes"]
    assert len(retrieval_res["data"]["nodes"]) >= 1

    stale_retrieval, is_err = _parse_result(
        asyncio.run(
            mcp.call_tool(
                "retrieve_project_context",
                {
                    "project_id": str(allowed_id),
                    "query": "UUID user schema",
                    "expected_revision": 0,
                },
            )
        )
    )
    assert is_err is True
    assert stale_retrieval["error"]["code"] == "STALE_REVISION"

    att_res, is_err = _parse_result(
        asyncio.run(
            mcp.call_tool(
                "get_context_attachment",
                {"project_id": str(allowed_id), "attachment_id": spec_id},
            )
        )
    )
    assert is_err is False
    assert att_res["data"]["attachment"]["content"] == "id UUID PK, email TEXT UNIQUE"

    priv_res, is_err = _parse_result(
        asyncio.run(
            mcp.call_tool(
                "get_context_attachment",
                {"project_id": str(allowed_id), "attachment_id": private_id},
            )
        )
    )
    assert is_err is True
    assert priv_res["error"]["code"] == "FORBIDDEN_PROJECT"

    tools_res, is_err = _parse_result(
        asyncio.run(
            mcp.call_tool(
                "list_node_tools",
                {"project_id": str(allowed_id), "node_id": ent_node["id"]},
            )
        )
    )
    assert is_err is False
    assert tools_res["data"]["tools"][0]["tool_id"] == "postgres.inspect"

    req_res, is_err = _parse_result(
        asyncio.run(
            mcp.call_tool(
                "check_tool_requirements",
                {"project_id": str(allowed_id), "tool_id": "postgres.inspect"},
            )
        )
    )
    assert is_err is False
    assert req_res["data"]["available"] is True

    ctx_upd_res, is_err = _parse_result(
        asyncio.run(
            mcp.call_tool(
                "request_context_update",
                {
                    "project_id": str(allowed_id),
                    "node_id": ent_node["id"],
                    "title": "Add index",
                    "attachment_type": "specification",
                    "proposed_content": "Add unique index on email",
                    "reason": "Performance",
                    "idempotency_key": "ctx-upd-1",
                },
            )
        )
    )
    assert is_err is False
    assert ctx_upd_res["data"]["status"] == "pending"
    assert ctx_upd_res["data"]["requires_human_approval"] is True
