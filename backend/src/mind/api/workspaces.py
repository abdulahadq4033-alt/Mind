"""Workspace REST endpoints under /api/v1/workspaces."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Query, status

from mind.api.deps import CurrentUser, DbSession
from mind.api.schemas import (
    WorkspaceCreate,
    WorkspaceListResponse,
    WorkspaceResponse,
    parse_cursor,
)
from mind.services.workspaces import WorkspaceService

router = APIRouter(prefix="/api/v1/workspaces", tags=["workspaces"])


@router.post("", response_model=WorkspaceResponse, status_code=status.HTTP_201_CREATED)
def create_workspace(
    payload: WorkspaceCreate,
    current_user: CurrentUser,
    session: DbSession,
) -> WorkspaceResponse:
    """Create a new workspace owned by the authenticated user."""
    workspace = WorkspaceService(session).create_workspace(
        name=payload.name,
        owner_id=current_user.id,
    )
    return WorkspaceResponse.model_validate(workspace)


@router.get("", response_model=WorkspaceListResponse)
def list_workspaces(
    current_user: CurrentUser,
    session: DbSession,
    limit: int = Query(default=50, ge=1, le=100),
    cursor: str | None = Query(default=None),
) -> WorkspaceListResponse:
    """List workspaces owned by the authenticated user."""
    items, next_cursor = WorkspaceService(session).list_workspaces(
        limit=limit,
        cursor=parse_cursor(cursor),
        owner_id=current_user.id,
    )
    return WorkspaceListResponse(
        items=[WorkspaceResponse.model_validate(item) for item in items],
        next_cursor=str(next_cursor) if next_cursor is not None else None,
    )


@router.get("/{workspace_id}", response_model=WorkspaceResponse)
def get_workspace(
    workspace_id: uuid.UUID,
    current_user: CurrentUser,
    session: DbSession,
) -> WorkspaceResponse:
    """Fetch a single workspace owned by the authenticated user."""
    workspace = WorkspaceService(session).get_workspace(
        workspace_id,
        owner_id=current_user.id,
    )
    return WorkspaceResponse.model_validate(workspace)
