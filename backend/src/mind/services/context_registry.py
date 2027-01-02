"""Typed Context Registry domain service shared by REST API and MCP server."""

from __future__ import annotations

import re
import uuid
from typing import Any

from sqlalchemy.orm import Session

from mind.domain.errors import ForbiddenError, NotFoundError, ValidationFailedError
from mind.domain.graph import Provenance
from mind.domain.proposals import ActorType, UpdateNodeOp
from mind.repositories.context_registry import ContextRegistryRepository
from mind.repositories.edges import EdgeRepository
from mind.repositories.models import ContextAttachment, ContextVersion, Node, Project
from mind.repositories.nodes import NodeRepository
from mind.repositories.projects import ProjectRepository
from mind.services.proposals import ProposalService

ATTACHMENT_TYPES: tuple[str, ...] = (
    "specification",
    "requirement",
    "technical_documentation",
    "github_repository",
    "repository_file",
    "repository_directory",
    "selected_repository_component",
    "code_snippet",
    "api_contract",
    "database_schema",
    "mcp_tool_reference",
    "dependency",
    "implementation_task",
    "validation_criteria",
    "test_case",
    "generated_artifact",
)

PERMISSION_SCOPES: tuple[str, ...] = (
    "public_project",
    "authorized_agent",
    "human_only",
)

_SECRET_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(?:sk|gsk|ghp|gho|ghu|ghs|glpat)-[A-Za-z0-9_-]{16,}\b"),
    re.compile(r"\bgithub_pat_[A-Za-z0-9_]{20,}\b"),
    re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
)

_REPO_ATTACHMENT_TYPES = {
    "github_repository",
    "repository_file",
    "repository_directory",
    "selected_repository_component",
}


def _assert_no_secrets(value: Any, *, field_name: str) -> None:
    """Reject payloads containing raw secret tokens or private keys."""
    if isinstance(value, str):
        for pattern in _SECRET_PATTERNS:
            if pattern.search(value):
                raise ValidationFailedError(
                    f"Potential secret detected in '{field_name}'; secrets cannot be stored in context.",
                    details={"field": field_name},
                )
    elif isinstance(value, dict):
        for k, v in value.items():
            _assert_no_secrets(v, field_name=f"{field_name}.{k}")
    elif isinstance(value, list):
        for idx, item in enumerate(value):
            _assert_no_secrets(item, field_name=f"{field_name}[{idx}]")


def _snapshot_attachment(att: ContextAttachment) -> dict[str, Any]:
    return {
        "attachment_type": att.attachment_type,
        "title": att.title,
        "source": att.source,
        "content": att.content,
        "external_ref": att.external_ref,
        "metadata_payload": dict(att.metadata_payload),
        "provenance": att.provenance,
        "permission_scope": att.permission_scope,
    }


def _serialize_attachment(att: ContextAttachment, *, include_content: bool = True) -> dict[str, Any]:
    data: dict[str, Any] = {
        "id": str(att.id),
        "project_id": str(att.project_id),
        "node_id": str(att.node_id),
        "attachment_type": att.attachment_type,
        "title": att.title,
        "source": att.source,
        "external_ref": att.external_ref,
        "metadata": dict(att.metadata_payload),
        "version": att.version,
        "provenance": att.provenance,
        "permission_scope": att.permission_scope,
        "created_at": att.created_at.isoformat() if att.created_at else None,
        "updated_at": att.updated_at.isoformat() if att.updated_at else None,
    }
    if include_content:
        data["content"] = att.content
    return data


class ContextRegistryService:
    """Authoritative Context Registry service for node-scoped typed attachments."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._projects = ProjectRepository(session)
        self._nodes = NodeRepository(session)
        self._edges = EdgeRepository(session)
        self._repo = ContextRegistryRepository(session)

    def _require_project(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> Project:
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )
        return project

    def _require_node(self, *, project_id: uuid.UUID, node_id: uuid.UUID) -> Node:
        node = self._nodes.get_by_id(project_id=project_id, node_id=node_id)
        if node is None:
            raise NotFoundError(
                "Node not found.",
                details={"project_id": str(project_id), "node_id": str(node_id)},
            )
        return node

    def _validate_attachment_fields(
        self,
        *,
        attachment_type: str,
        title: str,
        content: str | None,
        external_ref: str | None,
        metadata_payload: dict[str, Any],
        provenance: str,
        permission_scope: str,
    ) -> None:
        if attachment_type not in ATTACHMENT_TYPES:
            raise ValidationFailedError(
                f"Unsupported attachment_type '{attachment_type}'.",
                details={"allowed_types": list(ATTACHMENT_TYPES)},
            )
        if provenance not in {p.value for p in Provenance}:
            raise ValidationFailedError(f"Unsupported provenance '{provenance}'.")
        if permission_scope not in PERMISSION_SCOPES:
            raise ValidationFailedError(f"Unsupported permission_scope '{permission_scope}'.")
        if not title.strip():
            raise ValidationFailedError("Attachment title must not be empty.")
        _assert_no_secrets(title, field_name="title")
        _assert_no_secrets(content, field_name="content")
        _assert_no_secrets(external_ref, field_name="external_ref")
        _assert_no_secrets(metadata_payload, field_name="metadata")

        if attachment_type in _REPO_ATTACHMENT_TYPES:
            has_repo_ref = bool(
                external_ref
                or metadata_payload.get("repo_url")
                or (metadata_payload.get("owner") and metadata_payload.get("repo"))
            )
            if not has_repo_ref:
                raise ValidationFailedError(
                    "Repository attachments require external_ref, repo_url, or owner/repo metadata."
                )

    def attach_context(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        node_id: uuid.UUID,
        attachment_type: str,
        title: str,
        source: str = "user",
        content: str | None = None,
        external_ref: str | None = None,
        metadata_payload: dict[str, Any] | None = None,
        provenance: str = "human",
        permission_scope: str = "authorized_agent",
        actor: str = "human",
        reason: str = "Initial attachment",
        task_id: uuid.UUID | None = None,
    ) -> ContextAttachment:
        """Create a typed context attachment on a node and record version 1."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        self._require_node(project_id=project_id, node_id=node_id)
        meta = dict(metadata_payload or {})
        self._validate_attachment_fields(
            attachment_type=attachment_type,
            title=title,
            content=content,
            external_ref=external_ref,
            metadata_payload=meta,
            provenance=provenance,
            permission_scope=permission_scope,
        )

        attachment = ContextAttachment(
            project_id=project_id,
            node_id=node_id,
            attachment_type=attachment_type,
            title=title.strip(),
            source=source.strip() or "user",
            content=content,
            external_ref=external_ref,
            metadata_payload=meta,
            version=1,
            provenance=provenance,
            permission_scope=permission_scope,
        )
        self._repo.add_attachment(attachment)
        self._repo.add_version(
            ContextVersion(
                attachment_id=attachment.id,
                project_id=project_id,
                node_id=node_id,
                version=1,
                previous_value=None,
                updated_value=_snapshot_attachment(attachment),
                actor=actor,
                reason=reason,
                task_id=task_id,
            )
        )
        self._session.commit()
        self._session.refresh(attachment)
        return attachment

    def update_attachment(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        attachment_id: uuid.UUID,
        title: str | None = None,
        content: str | None = None,
        external_ref: str | None = None,
        metadata_payload: dict[str, Any] | None = None,
        permission_scope: str | None = None,
        actor: str = "human",
        reason: str = "Updated attachment",
        task_id: uuid.UUID | None = None,
    ) -> ContextAttachment:
        """Update an existing context attachment and append a ContextVersion."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        att = self._repo.get_attachment(project_id=project_id, attachment_id=attachment_id)
        if att is None:
            raise NotFoundError(
                "Context attachment not found.",
                details={"attachment_id": str(attachment_id)},
            )
        previous = _snapshot_attachment(att)
        new_title = title.strip() if title is not None else att.title
        new_content = content if content is not None else att.content
        new_ref = external_ref if external_ref is not None else att.external_ref
        new_meta = dict(metadata_payload) if metadata_payload is not None else dict(att.metadata_payload)
        new_perm = permission_scope if permission_scope is not None else att.permission_scope

        self._validate_attachment_fields(
            attachment_type=att.attachment_type,
            title=new_title,
            content=new_content,
            external_ref=new_ref,
            metadata_payload=new_meta,
            provenance=att.provenance,
            permission_scope=new_perm,
        )

        att.title = new_title
        att.content = new_content
        att.external_ref = new_ref
        att.metadata_payload = new_meta
        att.permission_scope = new_perm
        att.version += 1

        self._repo.add_version(
            ContextVersion(
                attachment_id=att.id,
                project_id=project_id,
                node_id=att.node_id,
                version=att.version,
                previous_value=previous,
                updated_value=_snapshot_attachment(att),
                actor=actor,
                reason=reason,
                task_id=task_id,
            )
        )
        self._session.commit()
        self._session.refresh(att)
        return att

    def delete_attachment(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        attachment_id: uuid.UUID,
    ) -> None:
        """Delete a context attachment."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        att = self._repo.get_attachment(project_id=project_id, attachment_id=attachment_id)
        if att is None:
            raise NotFoundError(
                "Context attachment not found.",
                details={"attachment_id": str(attachment_id)},
            )
        self._repo.delete_attachment(att)
        self._session.commit()

    def list_node_attachments(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        node_id: uuid.UUID,
        attachment_types: list[str] | None = None,
        for_agent: bool = False,
    ) -> list[ContextAttachment]:
        """List attachments for a node, filtering out human_only items for agents."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        self._require_node(project_id=project_id, node_id=node_id)
        items = self._repo.list_by_node(
            project_id=project_id,
            node_id=node_id,
            attachment_types=attachment_types,
        )
        if for_agent:
            items = [item for item in items if item.permission_scope != "human_only"]
        return items

    def get_context_attachment(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        attachment_id: uuid.UUID,
        for_agent: bool = False,
    ) -> dict[str, Any]:
        """Retrieve a single authorized attachment with provenance and version info."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        att = self._repo.get_attachment(project_id=project_id, attachment_id=attachment_id)
        if att is None:
            raise NotFoundError(
                "Context attachment not found.",
                details={"attachment_id": str(attachment_id)},
            )
        if for_agent and att.permission_scope == "human_only":
            raise ForbiddenError(
                "Attachment is restricted to human users and not accessible to agents.",
                details={"attachment_id": str(attachment_id)},
            )
        return _serialize_attachment(att, include_content=True)

    def list_versions(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        attachment_id: uuid.UUID,
    ) -> list[ContextVersion]:
        """List version history for an attachment."""
        self._require_project(workspace_id=workspace_id, project_id=project_id)
        att = self._repo.get_attachment(project_id=project_id, attachment_id=attachment_id)
        if att is None:
            raise NotFoundError(
                "Context attachment not found.",
                details={"attachment_id": str(attachment_id)},
            )
        return self._repo.list_versions(project_id=project_id, attachment_id=attachment_id)

    def get_node_context(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        node_id: uuid.UUID,
        for_agent: bool = True,
    ) -> dict[str, Any]:
        """Return lazy, node-scoped context: node, dependencies, attachment refs, tasks, tools."""
        project = self._require_project(workspace_id=workspace_id, project_id=project_id)
        node = self._require_node(project_id=project_id, node_id=node_id)

        all_nodes = self._nodes.list_all(project_id=project_id)
        by_id = {n.id: n for n in all_nodes}
        all_edges = self._edges.list_all(project_id=project_id)

        dependencies: list[dict[str, Any]] = []
        related_tasks: list[dict[str, Any]] = []
        for edge in all_edges:
            if edge.source_id == node.id and edge.target_id in by_id:
                target = by_id[edge.target_id]
                dependencies.append(
                    {
                        "edge_id": str(edge.id),
                        "direction": "outgoing",
                        "edge_type": edge.type,
                        "node_id": str(target.id),
                        "key": target.key,
                        "type": target.type,
                        "title": target.title,
                    }
                )
            elif edge.target_id == node.id and edge.source_id in by_id:
                source = by_id[edge.source_id]
                entry = {
                    "edge_id": str(edge.id),
                    "direction": "incoming",
                    "edge_type": edge.type,
                    "node_id": str(source.id),
                    "key": source.key,
                    "type": source.type,
                    "title": source.title,
                }
                if source.type == "task":
                    related_tasks.append(
                        {
                            "id": str(source.id),
                            "key": source.key,
                            "title": source.title,
                            "status": source.status,
                        }
                    )
                else:
                    dependencies.append(entry)

        attachments = self.list_node_attachments(
            workspace_id=workspace_id,
            project_id=project_id,
            node_id=node_id,
            for_agent=for_agent,
        )
        attachment_refs = [
            _serialize_attachment(att, include_content=False)
            for att in attachments
            if att.attachment_type != "mcp_tool_reference"
        ]
        tools = [
            self._tool_from_attachment(att)
            for att in attachments
            if att.attachment_type == "mcp_tool_reference"
        ]

        return {
            "revision": project.current_revision,
            "project_id": str(project.id),
            "graph_revision": project.current_revision,
            "node": {
                "id": str(node.id),
                "key": node.key,
                "type": node.type,
                "title": node.title,
                "status": node.status,
                "provenance": node.provenance,
                "data": dict(node.data),
            },
            "dependencies": dependencies,
            "attachment_references": attachment_refs,
            "implementation_tasks": related_tasks,
            "associated_tools": tools,
        }

    def search_project_context(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        query: str,
        node_id: uuid.UUID | None = None,
        attachment_types: list[str] | None = None,
        limit: int = 20,
        for_agent: bool = True,
    ) -> dict[str, Any]:
        """Search authorized project context attachments by keyword and relevance score."""
        project = self._require_project(workspace_id=workspace_id, project_id=project_id)
        if not query.strip():
            raise ValidationFailedError("Search query must not be empty.")
        terms = [t.lower() for t in re.split(r"\W+", query.strip()) if len(t) >= 2]
        node_ids = [node_id] if node_id is not None else None
        candidates = self._repo.list_by_project(
            project_id=project_id,
            node_ids=node_ids,
            attachment_types=attachment_types,
        )
        if for_agent:
            candidates = [c for c in candidates if c.permission_scope != "human_only"]

        scored: list[tuple[int, ContextAttachment]] = []
        for att in candidates:
            haystack = " ".join(
                [
                    att.title,
                    att.attachment_type,
                    att.source,
                    att.external_ref or "",
                    att.content or "",
                ]
            ).lower()
            score = sum(haystack.count(term) for term in terms)
            if query.strip().lower() in haystack:
                score += 3
            if score > 0:
                scored.append((score, att))

        scored.sort(key=lambda pair: (-pair[0], pair[1].title.lower()))
        results = []
        for score, att in scored[:limit]:
            item = _serialize_attachment(att, include_content=False)
            item["relevance_score"] = score
            results.append(item)

        return {
            "revision": project.current_revision,
            "query": query,
            "results": results,
            "total_matches": len(scored),
        }

    def _tool_from_attachment(self, att: ContextAttachment) -> dict[str, Any]:
        meta = dict(att.metadata_payload)
        return {
            "attachment_id": str(att.id),
            "tool_id": str(meta.get("tool_id") or att.external_ref or att.title),
            "name": att.title,
            "description": att.content or str(meta.get("description") or ""),
            "input_schema": meta.get("input_schema") or {},
            "invocation_conditions": meta.get("invocation_conditions") or [],
            "required_permissions": meta.get("required_permissions") or ["project:read"],
            "confirmation_required": bool(meta.get("confirmation_required", False)),
            "available": bool(meta.get("available", True)),
        }

    def list_node_tools(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        node_id: uuid.UUID,
    ) -> dict[str, Any]:
        """List MCP tools associated with a node."""
        project = self._require_project(workspace_id=workspace_id, project_id=project_id)
        attachments = self.list_node_attachments(
            workspace_id=workspace_id,
            project_id=project_id,
            node_id=node_id,
            attachment_types=["mcp_tool_reference"],
            for_agent=True,
        )
        return {
            "revision": project.current_revision,
            "node_id": str(node_id),
            "tools": [self._tool_from_attachment(att) for att in attachments],
        }

    def check_tool_requirements(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        tool_id: str,
    ) -> dict[str, Any]:
        """Check availability, permissions, prerequisites, and confirmation for a tool."""
        project = self._require_project(workspace_id=workspace_id, project_id=project_id)
        attachments = self._repo.list_by_project(
            project_id=project_id,
            attachment_types=["mcp_tool_reference"],
        )
        for att in attachments:
            tool = self._tool_from_attachment(att)
            if tool["tool_id"] == tool_id or tool["name"] == tool_id:
                meta = dict(att.metadata_payload)
                missing = list(meta.get("missing_prerequisites") or [])
                return {
                    "revision": project.current_revision,
                    "tool_id": tool["tool_id"],
                    "available": bool(tool["available"]) and len(missing) == 0,
                    "required_permissions": tool["required_permissions"],
                    "missing_prerequisites": missing,
                    "confirmation_required": tool["confirmation_required"],
                }
        return {
            "revision": project.current_revision,
            "tool_id": tool_id,
            "available": False,
            "required_permissions": [],
            "missing_prerequisites": ["Tool is not registered on any node in this project."],
            "confirmation_required": True,
        }

    def request_context_update(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        node_id: uuid.UUID,
        title: str,
        attachment_type: str,
        proposed_content: str,
        reason: str,
        idempotency_key: str,
    ) -> dict[str, Any]:
        """Record an agent's context update request as a pending proposal (never auto-applies)."""
        project = self._require_project(workspace_id=workspace_id, project_id=project_id)
        node = self._require_node(project_id=project_id, node_id=node_id)
        if attachment_type not in ATTACHMENT_TYPES:
            raise ValidationFailedError(f"Unsupported attachment_type '{attachment_type}'.")
        _assert_no_secrets(proposed_content, field_name="proposed_content")
        _assert_no_secrets(title, field_name="title")

        existing_requests = list(node.data.get("pending_context_requests", []))
        existing_requests.append(
            {
                "title": title.strip(),
                "attachment_type": attachment_type,
                "proposed_content": proposed_content,
                "reason": reason,
            }
        )
        op = UpdateNodeOp(
            op="update_node",
            key=node.key,
            data={**dict(node.data), "pending_context_requests": existing_requests},
        )
        proposal, _created = ProposalService(self._session).create_proposal(
            workspace_id=workspace_id,
            project_id=project_id,
            base_revision=project.current_revision,
            operations=[op],
            rationale=f"[Context Update Request] {title}: {reason}",
            actor=ActorType.AGENT,
            idempotency_key=idempotency_key,
        )
        return {
            "revision": project.current_revision,
            "proposal_id": str(proposal.id),
            "status": proposal.status,
            "requires_human_approval": True,
        }
