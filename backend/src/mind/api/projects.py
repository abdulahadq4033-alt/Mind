"""Project REST endpoints nested under /api/v1/workspaces/{workspace_id}/projects."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query, status

from mind.api.deps import DbSession, require_owned_workspace
from mind.api.schemas import (
    ProjectCreate,
    ProjectListResponse,
    ProjectResponse,
    parse_cursor,
)
from mind.services.projects import ProjectService

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects",
    tags=["projects"],
    dependencies=[Depends(require_owned_workspace)],
)


@router.post("", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED)
def create_project(
    workspace_id: uuid.UUID,
    payload: ProjectCreate,
    session: DbSession,
) -> ProjectResponse:
    """Create a project inside the specified workspace."""
    project = ProjectService(session).create_project(
        workspace_id=workspace_id,
        name=payload.name,
    )
    return ProjectResponse.model_validate(project)


@router.get("", response_model=ProjectListResponse)
def list_projects(
    workspace_id: uuid.UUID,
    session: DbSession,
    limit: int = Query(default=50, ge=1, le=100),
    cursor: str | None = Query(default=None),
) -> ProjectListResponse:
    """List projects belonging to the specified workspace."""
    items, next_cursor = ProjectService(session).list_projects(
        workspace_id=workspace_id,
        limit=limit,
        cursor=parse_cursor(cursor),
    )
    return ProjectListResponse(
        items=[ProjectResponse.model_validate(item) for item in items],
        next_cursor=str(next_cursor) if next_cursor is not None else None,
    )


@router.get("/{project_id}", response_model=ProjectResponse)
def get_project(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
) -> ProjectResponse:
    """Fetch a project only if it belongs to the specified workspace."""
    project = ProjectService(session).get_project(
        workspace_id=workspace_id,
        project_id=project_id,
    )
    return ProjectResponse.model_validate(project)
