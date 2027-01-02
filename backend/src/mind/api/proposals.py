"""Change proposal, approval, revision, and decision REST endpoints."""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status

from mind.api.deps import DbSession, require_owned_workspace
from mind.api.schemas import (
    ApprovalResponse,
    ApprovalResultResponse,
    DecisionActionRequest,
    NodeListResponse,
    NodeResponse,
    ProposalCreate,
    ProposalListResponse,
    ProposalResponse,
    RejectionResultResponse,
    RevisionListResponse,
    RevisionResponse,
    parse_cursor,
)
from mind.domain.errors import ValidationFailedError
from mind.domain.proposals import ProposalStatus
from mind.services.proposals import ProposalService

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}",
    tags=["proposals"],
    dependencies=[Depends(require_owned_workspace)],
)


def _parse_int_cursor(cursor: str | None) -> int | None:
    if cursor is None:
        return None
    try:
        return int(cursor)
    except ValueError as exc:
        raise ValidationFailedError(
            "Invalid integer pagination cursor.",
            details={"cursor": cursor},
        ) from exc


@router.post("/proposals", response_model=ProposalResponse, status_code=status.HTTP_201_CREATED)
def create_proposal(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: ProposalCreate,
    session: DbSession,
    response: Response,
) -> ProposalResponse:
    """Create a pending graph change proposal (idempotent by idempotency_key)."""
    proposal, created = ProposalService(session).create_proposal(
        workspace_id=workspace_id,
        project_id=project_id,
        base_revision=payload.base_revision,
        operations=payload.operations,
        rationale=payload.rationale,
        actor=payload.actor,
        idempotency_key=payload.idempotency_key,
    )
    if not created:
        response.status_code = status.HTTP_200_OK
    return ProposalResponse.model_validate(proposal)


@router.get("/proposals", response_model=ProposalListResponse)
def list_proposals(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
    limit: int = Query(default=50, ge=1, le=100),
    cursor: str | None = Query(default=None),
    status_filter: Annotated[ProposalStatus | None, Query(alias="status")] = None,
) -> ProposalListResponse:
    """List change proposals in a workspace-scoped project."""
    items, next_cursor = ProposalService(session).list_proposals(
        workspace_id=workspace_id,
        project_id=project_id,
        limit=limit,
        cursor=parse_cursor(cursor),
        status=status_filter.value if status_filter is not None else None,
    )
    return ProposalListResponse(
        items=[ProposalResponse.model_validate(item) for item in items],
        next_cursor=str(next_cursor) if next_cursor is not None else None,
    )


@router.get("/proposals/{proposal_id}", response_model=ProposalResponse)
def get_proposal(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    session: DbSession,
) -> ProposalResponse:
    """Fetch a single change proposal."""
    proposal = ProposalService(session).get_proposal(
        workspace_id=workspace_id,
        project_id=project_id,
        proposal_id=proposal_id,
    )
    return ProposalResponse.model_validate(proposal)


@router.post("/proposals/{proposal_id}/approve", response_model=ApprovalResultResponse)
def approve_proposal(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    payload: DecisionActionRequest,
    session: DbSession,
) -> ApprovalResultResponse:
    """Atomically approve a pending proposal and create a new revision."""
    proposal, approval, revision = ProposalService(session).approve_proposal(
        workspace_id=workspace_id,
        project_id=project_id,
        proposal_id=proposal_id,
        decided_by=payload.decided_by,
        comment=payload.comment,
    )
    return ApprovalResultResponse(
        proposal=ProposalResponse.model_validate(proposal),
        approval=ApprovalResponse.model_validate(approval),
        revision=RevisionResponse.model_validate(revision),
    )


@router.post("/proposals/{proposal_id}/reject", response_model=RejectionResultResponse)
def reject_proposal(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    proposal_id: uuid.UUID,
    payload: DecisionActionRequest,
    session: DbSession,
) -> RejectionResultResponse:
    """Reject a pending proposal without modifying the graph."""
    proposal, approval = ProposalService(session).reject_proposal(
        workspace_id=workspace_id,
        project_id=project_id,
        proposal_id=proposal_id,
        decided_by=payload.decided_by,
        comment=payload.comment,
    )
    return RejectionResultResponse(
        proposal=ProposalResponse.model_validate(proposal),
        approval=ApprovalResponse.model_validate(approval),
    )


@router.get("/revisions", response_model=RevisionListResponse)
def list_revisions(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
    limit: int = Query(default=50, ge=1, le=100),
    cursor: str | None = Query(default=None),
) -> RevisionListResponse:
    """List immutable revisions in a workspace-scoped project."""
    items, next_cursor = ProposalService(session).list_revisions(
        workspace_id=workspace_id,
        project_id=project_id,
        limit=limit,
        cursor=_parse_int_cursor(cursor),
    )
    return RevisionListResponse(
        items=[RevisionResponse.model_validate(item) for item in items],
        next_cursor=str(next_cursor) if next_cursor is not None else None,
    )


@router.get("/revisions/{revision_number}", response_model=RevisionResponse)
def get_revision(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    revision_number: int,
    session: DbSession,
) -> RevisionResponse:
    """Fetch a single revision snapshot by number."""
    revision = ProposalService(session).get_revision(
        workspace_id=workspace_id,
        project_id=project_id,
        revision_number=revision_number,
    )
    return RevisionResponse.model_validate(revision)


@router.get("/decisions", response_model=NodeListResponse)
def list_decisions(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
    limit: int = Query(default=50, ge=1, le=100),
    cursor: str | None = Query(default=None),
) -> NodeListResponse:
    """List decision (ADR) nodes in a workspace-scoped project."""
    items, next_cursor = ProposalService(session).list_decisions(
        workspace_id=workspace_id,
        project_id=project_id,
        limit=limit,
        cursor=parse_cursor(cursor),
    )
    return NodeListResponse(
        items=[NodeResponse.model_validate(item) for item in items],
        next_cursor=str(next_cursor) if next_cursor is not None else None,
    )
