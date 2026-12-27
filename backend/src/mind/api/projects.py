"""Project REST endpoints nested under /api/v1/workspaces/{workspace_id}/projects."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Query, Response, status

from mind.api.deps import DbSession, require_owned_workspace
from mind.api.schemas import (
    ActivityEventResponse,
    ActivityListResponse,
    ProjectCreate,
    ProjectListResponse,
    ProjectResponse,
    ProjectUpdate,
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
        description=payload.description,
        template_id=payload.template_id,
        status=payload.status,
        category=payload.category,
        workspace_state=payload.workspace_state,
    )
    return ProjectResponse.model_validate(project)


@router.get("", response_model=ProjectListResponse)
def list_projects(
    workspace_id: uuid.UUID,
    session: DbSession,
    limit: int = Query(default=50, ge=1, le=100),
    cursor: str | None = Query(default=None),
    search: str | None = Query(default=None),
    project_status: str | None = Query(default=None, alias="status"),
) -> ProjectListResponse:
    """List projects belonging to the specified workspace."""
    items, next_cursor = ProjectService(session).list_projects(
        workspace_id=workspace_id,
        limit=limit,
        cursor=parse_cursor(cursor),
        search=search,
        status=project_status,
    )
    return ProjectListResponse(
        items=[ProjectResponse.model_validate(item) for item in items],
        next_cursor=str(next_cursor) if next_cursor is not None else None,
    )


@router.get("/activity", response_model=ActivityListResponse)
def list_workspace_activity(
    workspace_id: uuid.UUID,
    session: DbSession,
    limit: int = Query(default=20, ge=1, le=100),
) -> ActivityListResponse:
    """List recent activity events in the specified workspace."""
    items = ProjectService(session).list_activity(workspace_id=workspace_id, limit=limit)
    return ActivityListResponse(
        items=[ActivityEventResponse.model_validate(item) for item in items],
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


@router.patch("/{project_id}", response_model=ProjectResponse)
def update_project(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: ProjectUpdate,
    session: DbSession,
) -> ProjectResponse:
    """Update project metadata or workspace state."""
    project = ProjectService(session).update_project(
        workspace_id=workspace_id,
        project_id=project_id,
        name=payload.name,
        description=payload.description,
        status=payload.status,
        category=payload.category,
        workspace_state=payload.workspace_state,
        touch_accessed=payload.touch_accessed,
        activity_kind=payload.activity_kind,
        activity_message=payload.activity_message,
    )
    return ProjectResponse.model_validate(project)


@router.delete("/{project_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_project(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
) -> Response:
    """Delete a project inside the specified workspace."""
    ProjectService(session).delete_project(
        workspace_id=workspace_id,
        project_id=project_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
