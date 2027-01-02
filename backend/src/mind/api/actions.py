"""Workspace AI action approval and rejection REST endpoints."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends

from mind.api.deps import CurrentUser, DbSession, require_owned_workspace
from mind.api.schemas import ProjectResponse
from mind.services.actions import ActionService

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}/actions",
    tags=["actions"],
    dependencies=[Depends(require_owned_workspace)],
)


@router.post("/{proposal_id}/approve")
def approve_workspace_action(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    current_user: CurrentUser,
    session: DbSession,
) -> dict[str, Any]:
    """Approve and execute a validated workspace action proposal."""
    project, result = ActionService(session).approve_action_proposal(
        workspace_id=workspace_id,
        project_id=project_id,
        proposal_id=proposal_id,
        actor_id=current_user.id,
    )
    return {
        "result": result,
        "project": ProjectResponse.model_validate(project).model_dump(mode="json"),
    }


@router.post("/{proposal_id}/reject")
def reject_workspace_action(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    current_user: CurrentUser,
    session: DbSession,
) -> dict[str, Any]:
    """Reject a pending workspace action proposal without modifying project state."""
    return ActionService(session).reject_action_proposal(
        workspace_id=workspace_id,
        project_id=project_id,
        proposal_id=proposal_id,
        actor_id=current_user.id,
    )
