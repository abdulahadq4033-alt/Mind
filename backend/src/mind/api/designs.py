"""Design Importer REST endpoints."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, Response, status
from pydantic import BaseModel, ConfigDict, Field

from mind.api.deps import CurrentUser, DbSession, require_owned_workspace
from mind.api.opensource import IntegrationProposalCreate, IntegrationProposalResponse
from mind.services.designs import DesignService

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}/designs",
    tags=["designs"],
    dependencies=[Depends(require_owned_workspace)],
)


class DesignRecordCreate(BaseModel):
    """Create and persist a DesignRecord + DesignSpec."""

    name: str = Field(min_length=1, max_length=200)
    kind: str = Field(min_length=1, max_length=32)
    spec_payload: dict[str, Any] = Field(default_factory=dict)


class DesignRecordUpdate(BaseModel):
    """Update a persisted DesignRecord."""

    name: str | None = Field(default=None, min_length=1, max_length=200)
    archived: bool | None = None
    spec_payload: dict[str, Any] | None = None


class DesignRecordResponse(BaseModel):
    """Serialized DesignRecord."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    owner_id: uuid.UUID
    name: str
    kind: str
    archived: bool
    spec_payload: dict[str, Any]
    created_at: datetime
    updated_at: datetime


@router.post("", response_model=DesignRecordResponse, status_code=status.HTTP_201_CREATED)
def create_design(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: DesignRecordCreate,
    current_user: CurrentUser,
    session: DbSession,
) -> DesignRecordResponse:
    """Persist an imported design record in PostgreSQL."""
    record = DesignService(session).create_design(
        workspace_id=workspace_id,
        project_id=project_id,
        owner_id=current_user.id,
        name=payload.name,
        kind=payload.kind,
        spec_payload=payload.spec_payload,
    )
    return DesignRecordResponse.model_validate(record)


@router.get("", response_model=list[DesignRecordResponse])
def list_designs(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    current_user: CurrentUser,
    session: DbSession,
) -> list[DesignRecordResponse]:
    """List persisted design records for the project."""
    records = DesignService(session).list_designs(
        workspace_id=workspace_id,
        project_id=project_id,
        owner_id=current_user.id,
    )
    return [DesignRecordResponse.model_validate(item) for item in records]


@router.get("/{design_id}", response_model=DesignRecordResponse)
def get_design(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    design_id: uuid.UUID,
    current_user: CurrentUser,
    session: DbSession,
) -> DesignRecordResponse:
    """Fetch a persisted design record."""
    record = DesignService(session).get_design(
        workspace_id=workspace_id,
        project_id=project_id,
        owner_id=current_user.id,
        design_id=design_id,
    )
    return DesignRecordResponse.model_validate(record)


@router.patch("/{design_id}", response_model=DesignRecordResponse)
def update_design(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    design_id: uuid.UUID,
    payload: DesignRecordUpdate,
    current_user: CurrentUser,
    session: DbSession,
) -> DesignRecordResponse:
    """Rename, archive/restore, or update a design record."""
    record = DesignService(session).update_design(
        workspace_id=workspace_id,
        project_id=project_id,
        owner_id=current_user.id,
        design_id=design_id,
        name=payload.name,
        archived=payload.archived,
        spec_payload=payload.spec_payload,
    )
    return DesignRecordResponse.model_validate(record)


@router.delete("/{design_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_design(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    design_id: uuid.UUID,
    current_user: CurrentUser,
    session: DbSession,
) -> Response:
    """Delete a design record."""
    DesignService(session).delete_design(
        workspace_id=workspace_id,
        project_id=project_id,
        owner_id=current_user.id,
        design_id=design_id,
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/proposals",
    response_model=IntegrationProposalResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_design_proposal(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: IntegrationProposalCreate,
    session: DbSession,
) -> IntegrationProposalResponse:
    """Persist a pending design integration proposal."""
    record = DesignService(session).create_proposal(
        workspace_id=workspace_id,
        project_id=project_id,
        source_ref=payload.source_ref,
        proposal_payload=payload.proposal_payload,
    )
    return IntegrationProposalResponse.model_validate(record)


@router.post("/proposals/{proposal_id}/approve", response_model=IntegrationProposalResponse)
def approve_design_proposal(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    session: DbSession,
) -> IntegrationProposalResponse:
    """Approve a design integration proposal."""
    record = DesignService(session).decide_proposal(
        workspace_id=workspace_id,
        project_id=project_id,
        proposal_id=proposal_id,
        decision="approved",
    )
    return IntegrationProposalResponse.model_validate(record)


@router.post("/proposals/{proposal_id}/reject", response_model=IntegrationProposalResponse)
def reject_design_proposal(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    session: DbSession,
) -> IntegrationProposalResponse:
    """Reject a design integration proposal."""
    record = DesignService(session).decide_proposal(
        workspace_id=workspace_id,
        project_id=project_id,
        proposal_id=proposal_id,
        decision="rejected",
    )
    return IntegrationProposalResponse.model_validate(record)


@router.post("/proposals/{proposal_id}/rollback", response_model=IntegrationProposalResponse)
def rollback_design_proposal(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    session: DbSession,
) -> IntegrationProposalResponse:
    """Roll back an approved design integration proposal."""
    record = DesignService(session).decide_proposal(
        workspace_id=workspace_id,
        project_id=project_id,
        proposal_id=proposal_id,
        decision="rolled_back",
    )
    return IntegrationProposalResponse.model_validate(record)
