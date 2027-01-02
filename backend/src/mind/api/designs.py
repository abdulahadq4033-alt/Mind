"""Design Importer REST endpoints."""

from __future__ import annotations

import json
import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, Request, Response, status
from pydantic import BaseModel, ConfigDict, Field

from mind.api.deps import CurrentUser, DbSession, require_owned_workspace
from mind.api.opensource import IntegrationProposalCreate, IntegrationProposalResponse
from mind.config import get_settings
from mind.domain.errors import ProviderError
from mind.inference.context_budget import ContextManager, ContextSection
from mind.inference.port import TaskType
from mind.inference.routing import StaticRouter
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


class DesignAskRequest(BaseModel):
    """Natural-language question about an imported DesignSpec or UI/UX flow."""

    design_id: str | None = None
    question: str = Field(min_length=2, max_length=1000)
    spec: dict[str, Any] = Field(default_factory=dict)
    profile: dict[str, Any] | None = None


@router.post("/ask")
def ask_design_assistant(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: DesignAskRequest,
    request: Request,
    current_user: CurrentUser,
    session: DbSession,
) -> dict[str, Any]:
    """Answer a DesignSpec / UI/UX question through the shared budgeted inference pipeline."""
    spec = payload.spec
    if not spec and payload.design_id:
        try:
            did = uuid.UUID(payload.design_id)
            record = DesignService(session).get_design(
                workspace_id=workspace_id,
                project_id=project_id,
                owner_id=current_user.id,
                design_id=did,
            )
            spec = record.spec_payload
        except (ValueError, Exception):
            spec = {}

    router_obj: StaticRouter | None = getattr(request.app.state, "inference_router", None)
    if router_obj is None:
        raise ProviderError("No inference router is configured.")
    selection = router_obj.resolve(TaskType.SYSTEM_ARCHITECTURE)

    settings = get_settings()
    ctx_mgr = ContextManager(
        max_input_tokens=settings.inference_max_input_tokens,
        reserved_output_tokens=settings.inference_reserved_output_tokens,
        max_payload_bytes=settings.inference_max_payload_bytes,
    )
    compact_spec = {
        "pages": (spec.get("pages") or [])[:15] if isinstance(spec.get("pages"), list) else [],
        "components": (
            (spec.get("components") or [])[:25]
            if isinstance(spec.get("components"), list)
            else []
        ),
        "tokens": (spec.get("tokens") or [])[:30] if isinstance(spec.get("tokens"), list) else [],
        "interactions": (
            (spec.get("interactions") or [])[:15]
            if isinstance(spec.get("interactions"), list)
            else []
        ),
        "breakpoints": spec.get("breakpoints") or [],
    }
    sections = [
        ContextSection(name="design_spec", priority=1, data=compact_spec),
        ContextSection(name="project_profile", priority=2, data=payload.profile or {}),
    ]
    system_prompt = (
        "You are Mind's Design & UI/UX assistant. Answer ONLY from the provided DesignSpec "
        "and project profile. Return one JSON object with keys: "
        "answer (string), kind ('analysis' or 'recommendation'), citations (array of strings)."
    )
    completion, _budgeted = ctx_mgr.complete_with_budget(
        provider=selection.provider,
        model=selection.model,
        system_prompt=system_prompt,
        user_question=payload.question.strip(),
        sections=sections,
    )
    try:
        parsed = json.loads(completion.content)
    except json.JSONDecodeError:
        parsed = {"answer": completion.content.strip(), "kind": "analysis", "citations": []}

    return {
        "answer": str(parsed.get("answer") or "").strip(),
        "kind": parsed.get("kind", "analysis"),
        "citations": parsed.get("citations") if isinstance(parsed.get("citations"), list) else [],
        "engine": {"mode": "model", "label": "GROQ AI", "model": selection.model},
    }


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
