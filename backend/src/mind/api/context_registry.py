"""REST endpoints for the typed Context Registry."""

from __future__ import annotations

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Query, Response, status
from pydantic import BaseModel, Field

from mind.api.deps import DbSession, require_owned_workspace
from mind.services.context_registry import ContextRegistryService
from mind.services.context_retrieval import ContextRetrievalService

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}/context",
    tags=["context-registry"],
    dependencies=[Depends(require_owned_workspace)],
)


class CreateAttachmentRequest(BaseModel):
    """Payload to attach typed context to a node."""

    node_id: uuid.UUID
    attachment_type: str = Field(min_length=1, max_length=64)
    title: str = Field(min_length=1, max_length=300)
    source: str = Field(default="user", max_length=200)
    content: str | None = None
    external_ref: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)
    provenance: str = Field(default="human")
    permission_scope: str = Field(default="authorized_agent")
    reason: str = Field(default="Initial attachment")


class UpdateAttachmentRequest(BaseModel):
    """Payload to update an existing context attachment."""

    title: str | None = Field(default=None, min_length=1, max_length=300)
    content: str | None = None
    external_ref: str | None = None
    metadata: dict[str, Any] | None = None
    permission_scope: str | None = None
    reason: str = Field(default="Updated attachment")


class RetrieveContextRequest(BaseModel):
    """Payload for shared hybrid GraphRAG context retrieval."""

    query: str = Field(min_length=1, max_length=500)
    node_types: list[str] | None = Field(default=None, max_length=12)
    top_k: int = Field(default=8, ge=1, le=20)
    max_nodes: int = Field(default=20, ge=1, le=50)
    max_edges: int = Field(default=40, ge=0, le=100)
    expand_depth: int = Field(default=1, ge=0, le=2)
    include_code: bool = True
    include_attachments: bool = True
    for_agent: bool = False
    use_reranker: bool | None = None
    expected_revision: int | None = Field(default=None, ge=0)
    max_context_chars: int | None = Field(default=None, ge=500, le=50000)


def _to_response(att: Any) -> dict[str, Any]:
    return {
        "id": str(att.id),
        "project_id": str(att.project_id),
        "node_id": str(att.node_id),
        "attachment_type": att.attachment_type,
        "title": att.title,
        "source": att.source,
        "content": att.content,
        "external_ref": att.external_ref,
        "metadata": dict(att.metadata_payload),
        "version": att.version,
        "provenance": att.provenance,
        "permission_scope": att.permission_scope,
        "created_at": att.created_at.isoformat() if att.created_at else None,
        "updated_at": att.updated_at.isoformat() if att.updated_at else None,
    }


@router.get("/nodes/{node_id}")
def get_node_context(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    node_id: uuid.UUID,
    session: DbSession,
) -> dict[str, Any]:
    """Return full node context including dependencies, attachment refs, tasks, and tools."""
    return ContextRegistryService(session).get_node_context(
        workspace_id=workspace_id,
        project_id=project_id,
        node_id=node_id,
        for_agent=False,
    )


@router.get("/nodes/{node_id}/attachments")
def list_node_attachments(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    node_id: uuid.UUID,
    session: DbSession,
    attachment_type: str | None = Query(default=None),
) -> dict[str, Any]:
    """List attachments for a node."""
    types = [attachment_type] if attachment_type else None
    items = ContextRegistryService(session).list_node_attachments(
        workspace_id=workspace_id,
        project_id=project_id,
        node_id=node_id,
        attachment_types=types,
        for_agent=False,
    )
    return {"items": [_to_response(item) for item in items]}


@router.post("/attachments", status_code=status.HTTP_201_CREATED)
def create_attachment(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: CreateAttachmentRequest,
    session: DbSession,
) -> dict[str, Any]:
    """Attach typed context to a node."""
    att = ContextRegistryService(session).attach_context(
        workspace_id=workspace_id,
        project_id=project_id,
        node_id=payload.node_id,
        attachment_type=payload.attachment_type,
        title=payload.title,
        source=payload.source,
        content=payload.content,
        external_ref=payload.external_ref,
        metadata_payload=payload.metadata,
        provenance=payload.provenance,
        permission_scope=payload.permission_scope,
        reason=payload.reason,
    )
    return _to_response(att)


@router.patch("/attachments/{attachment_id}")
def update_attachment(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    attachment_id: uuid.UUID,
    payload: UpdateAttachmentRequest,
    session: DbSession,
) -> dict[str, Any]:
    """Update a context attachment and record a new version."""
    att = ContextRegistryService(session).update_attachment(
        workspace_id=workspace_id,
        project_id=project_id,
        attachment_id=attachment_id,
        title=payload.title,
        content=payload.content,
        external_ref=payload.external_ref,
        metadata_payload=payload.metadata,
        permission_scope=payload.permission_scope,
        reason=payload.reason,
    )
    return _to_response(att)


@router.delete(
    "/attachments/{attachment_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    response_class=Response,
)
def delete_attachment(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    attachment_id: uuid.UUID,
    session: DbSession,
) -> Response:
    """Delete a context attachment."""
    ContextRegistryService(session).delete_attachment(
        workspace_id=workspace_id,
        project_id=project_id,
        attachment_id=attachment_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/attachments/{attachment_id}/versions")
def list_attachment_versions(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    attachment_id: uuid.UUID,
    session: DbSession,
) -> dict[str, Any]:
    """List immutable version history for a context attachment."""
    versions = ContextRegistryService(session).list_versions(
        workspace_id=workspace_id,
        project_id=project_id,
        attachment_id=attachment_id,
    )
    return {
        "items": [
            {
                "id": str(v.id),
                "version": v.version,
                "previous_value": v.previous_value,
                "updated_value": v.updated_value,
                "actor": v.actor,
                "reason": v.reason,
                "task_id": str(v.task_id) if v.task_id else None,
                "created_at": v.created_at.isoformat() if v.created_at else None,
            }
            for v in versions
        ]
    }


@router.post("/retrieve")
def retrieve_context(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: RetrieveContextRequest,
    session: DbSession,
) -> dict[str, Any]:
    """Retrieve ranked, graph-aware project context with provenance and revision."""
    return ContextRetrievalService(session).retrieve(
        workspace_id=workspace_id,
        project_id=project_id,
        query=payload.query,
        top_k=payload.top_k,
        max_nodes=payload.max_nodes,
        max_edges=payload.max_edges,
        expand_depth=payload.expand_depth,
        node_types=payload.node_types,
        include_code=payload.include_code,
        include_attachments=payload.include_attachments,
        for_agent=payload.for_agent,
        use_reranker=payload.use_reranker,
        expected_revision=payload.expected_revision,
        max_context_chars=payload.max_context_chars,
    )


@router.get("/search")
def search_context(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
    q: Annotated[str, Query(min_length=1)],
    node_id: Annotated[uuid.UUID | None, Query()] = None,
) -> dict[str, Any]:
    """Search project context attachments."""
    return ContextRegistryService(session).search_project_context(
        workspace_id=workspace_id,
        project_id=project_id,
        query=q,
        node_id=node_id,
        for_agent=False,
    )
