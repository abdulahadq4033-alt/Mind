"""Planning intelligence REST endpoint."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Request, status

from mind.api.deps import DbSession
from mind.api.schemas import (
    InferenceMetricsResponse,
    PlanningDraftRequest,
    PlanningDraftResponse,
    ProposalResponse,
)
from mind.inference.routing import StaticRouter
from mind.services.planning import PlanningService

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}/planning",
    tags=["planning"],
)


@router.post("/draft", response_model=PlanningDraftResponse, status_code=status.HTTP_201_CREATED)
def draft_proposal(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: PlanningDraftRequest,
    request: Request,
    session: DbSession,
) -> PlanningDraftResponse:
    """Draft a pending change proposal using the configured inference pipeline."""
    router_instance: StaticRouter = request.app.state.inference_router
    proposal, metrics = PlanningService(session, router=router_instance).draft_proposal(
        workspace_id=workspace_id,
        project_id=project_id,
        task_type=payload.task_type,
        prompt=payload.prompt,
        idempotency_key=payload.idempotency_key,
    )
    return PlanningDraftResponse(
        proposal=ProposalResponse.model_validate(proposal),
        metrics=InferenceMetricsResponse(
            model=metrics.model,
            prompt_version=metrics.prompt_version,
            input_tokens=metrics.input_tokens,
            output_tokens=metrics.output_tokens,
            latency_ms=metrics.latency_ms,
            repaired=metrics.repaired,
        ),
    )
