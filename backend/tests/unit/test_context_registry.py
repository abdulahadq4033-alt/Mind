"""Unit tests for the typed Context Registry service."""

from __future__ import annotations

import uuid
from unittest.mock import MagicMock

import pytest

from mind.domain.errors import ForbiddenError, ValidationFailedError
from mind.repositories.models import ContextAttachment, Node, Project
from mind.services.context_registry import ATTACHMENT_TYPES, ContextRegistryService


def _make_service() -> tuple[ContextRegistryService, MagicMock, uuid.UUID, uuid.UUID, uuid.UUID]:
    session = MagicMock()
    svc = ContextRegistryService(session)
    ws_id = uuid.uuid4()
    proj_id = uuid.uuid4()
    node_id = uuid.uuid4()

    project = Project(id=proj_id, workspace_id=ws_id, name="Test", current_revision=3)
    node = Node(
        id=node_id,
        project_id=proj_id,
        key="auth",
        type="auth_rule",
        title="JWT Authentication",
        data={"description": "JWT auth"},
        status="active",
        provenance="human",
    )
    svc._projects = MagicMock()
    svc._projects.get_by_id.return_value = project
    svc._nodes = MagicMock()
    svc._nodes.get_by_id.return_value = node
    svc._nodes.list_all.return_value = [node]
    svc._edges = MagicMock()
    svc._edges.list_all.return_value = []
    svc._repo = MagicMock()
    return svc, session, ws_id, proj_id, node_id


def test_attach_context_validates_types_and_secrets() -> None:
    svc, session, ws_id, proj_id, node_id = _make_service()
    assert len(ATTACHMENT_TYPES) == 16

    att = svc.attach_context(
        workspace_id=ws_id,
        project_id=proj_id,
        node_id=node_id,
        attachment_type="specification",
        title="Auth Spec",
        content="Use RS256 JWT tokens.",
    )
    assert att.attachment_type == "specification"
    assert att.version == 1
    svc._repo.add_attachment.assert_called_once()
    svc._repo.add_version.assert_called_once()
    session.commit.assert_called_once()

    with pytest.raises(ValidationFailedError):
        svc.attach_context(
            workspace_id=ws_id,
            project_id=proj_id,
            node_id=node_id,
            attachment_type="unknown_type",
            title="Bad",
        )

    with pytest.raises(ValidationFailedError, match="Potential secret"):
        svc.attach_context(
            workspace_id=ws_id,
            project_id=proj_id,
            node_id=node_id,
            attachment_type="code_snippet",
            title="Leaked key",
            content="api_key = 'sk-1234567890abcdef1234567890'",
        )


def test_repo_attachment_requires_reference() -> None:
    svc, _, ws_id, proj_id, node_id = _make_service()
    with pytest.raises(ValidationFailedError, match="Repository attachments"):
        svc.attach_context(
            workspace_id=ws_id,
            project_id=proj_id,
            node_id=node_id,
            attachment_type="github_repository",
            title="Missing Ref",
        )


def test_agent_cannot_read_human_only_attachment() -> None:
    svc, _, ws_id, proj_id, node_id = _make_service()
    att_id = uuid.uuid4()
    svc._repo.get_attachment.return_value = ContextAttachment(
        id=att_id,
        project_id=proj_id,
        node_id=node_id,
        attachment_type="specification",
        title="Internal HR Note",
        source="user",
        content="Private",
        metadata_payload={},
        version=1,
        provenance="human",
        permission_scope="human_only",
    )

    with pytest.raises(ForbiddenError):
        svc.get_context_attachment(
            workspace_id=ws_id,
            project_id=proj_id,
            attachment_id=att_id,
            for_agent=True,
        )

    human_view = svc.get_context_attachment(
        workspace_id=ws_id,
        project_id=proj_id,
        attachment_id=att_id,
        for_agent=False,
    )
    assert human_view["content"] == "Private"


def test_tool_requirements_and_listing() -> None:
    svc, _, ws_id, proj_id, node_id = _make_service()
    tool_att = ContextAttachment(
        id=uuid.uuid4(),
        project_id=proj_id,
        node_id=node_id,
        attachment_type="mcp_tool_reference",
        title="DB Schema Inspector",
        source="user",
        content="Inspects PostgreSQL schema",
        external_ref="postgres.inspect_schema",
        metadata_payload={
            "tool_id": "postgres.inspect_schema",
            "required_permissions": ["db:read"],
            "confirmation_required": False,
            "available": True,
        },
        version=1,
        provenance="human",
        permission_scope="authorized_agent",
    )
    svc._repo.list_by_node.return_value = [tool_att]
    svc._repo.list_by_project.return_value = [tool_att]

    listed = svc.list_node_tools(workspace_id=ws_id, project_id=proj_id, node_id=node_id)
    assert len(listed["tools"]) == 1
    assert listed["tools"][0]["tool_id"] == "postgres.inspect_schema"

    req = svc.check_tool_requirements(
        workspace_id=ws_id, project_id=proj_id, tool_id="postgres.inspect_schema"
    )
    assert req["available"] is True
    assert req["required_permissions"] == ["db:read"]
