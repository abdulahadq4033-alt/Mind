"""Graph read REST endpoints nested under workspace-scoped projects."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query

from mind.api.deps import DbSession, require_owned_workspace
from mind.api.schemas import (
    EdgeListResponse,
    EdgeResponse,
    NodeListResponse,
    NodeResponse,
    parse_cursor,
)
from mind.domain.graph import EdgeType, NodeType
from mind.services.graph import GraphReadService

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}",
    tags=["graph"],
    dependencies=[Depends(require_owned_workspace)],
)


@router.get("/nodes", response_model=NodeListResponse)
def list_nodes(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
    limit: int = Query(default=50, ge=1, le=100),
    cursor: str | None = Query(default=None),
    type: NodeType | None = None,
    status: str | None = Query(default=None),
) -> NodeListResponse:
    """List nodes in a workspace-scoped project."""
    items, next_cursor = GraphReadService(session).list_nodes(
        workspace_id=workspace_id,
        project_id=project_id,
        limit=limit,
        cursor=parse_cursor(cursor),
        node_type=type.value if type is not None else None,
        status=status,
    )
    return NodeListResponse(
        items=[NodeResponse.model_validate(item) for item in items],
        next_cursor=str(next_cursor) if next_cursor is not None else None,
    )


@router.get("/nodes/{node_id}", response_model=NodeResponse)
def get_node(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    node_id: uuid.UUID,
    session: DbSession,
) -> NodeResponse:
    """Fetch a single node in a workspace-scoped project."""
    node = GraphReadService(session).get_node(
        workspace_id=workspace_id,
        project_id=project_id,
        node_id=node_id,
    )
    return NodeResponse.model_validate(node)


@router.get("/edges", response_model=EdgeListResponse)
def list_edges(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
    limit: int = Query(default=50, ge=1, le=100),
    cursor: str | None = Query(default=None),
    type: EdgeType | None = None,
) -> EdgeListResponse:
    """List edges in a workspace-scoped project."""
    items, next_cursor = GraphReadService(session).list_edges(
        workspace_id=workspace_id,
        project_id=project_id,
        limit=limit,
        cursor=parse_cursor(cursor),
        edge_type=type.value if type is not None else None,
    )
    return EdgeListResponse(
        items=[EdgeResponse.model_validate(item) for item in items],
        next_cursor=str(next_cursor) if next_cursor is not None else None,
    )
