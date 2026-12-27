"""Planning intelligence REST endpoint."""

from __future__ import annotations

import base64
import binascii
import uuid

from fastapi import APIRouter, Depends, Query, Request, status

from mind.api.deps import DbSession, require_owned_workspace
from mind.api.schemas import (
    InferenceMetricsResponse,
    PlanningDraftRequest,
    PlanningDraftResponse,
    PlanningIngestRequest,
    PlanningIngestResponse,
    PlanningSessionCreateRequest,
    PlanningSessionListResponse,
    PlanningSessionResponse,
    ProposalResponse,
    parse_cursor,
)
from mind.domain.errors import ValidationFailedError
from mind.inference.routing import StaticRouter
from mind.services.planning import PlanningService
from mind.services.planning_harness import PlanningHarnessService

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}/planning",
    tags=["planning"],
    dependencies=[Depends(require_owned_workspace)],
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


@router.post(
    "/sessions",
    response_model=PlanningSessionResponse,
    status_code=status.HTTP_201_CREATED,
)
def create_planning_session(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: PlanningSessionCreateRequest,
    request: Request,
    session: DbSession,
) -> PlanningSessionResponse:
    """Create and execute a deterministic Planning Agent session."""
    router_instance: StaticRouter = request.app.state.inference_router
    ps = PlanningHarnessService(session, router=router_instance).create_and_run_session(
        workspace_id=workspace_id,
        project_id=project_id,
        objective=payload.objective,
        requested_capabilities=payload.requested_capabilities,
    )
    return PlanningSessionResponse.model_validate(ps)


@router.get("/sessions", response_model=PlanningSessionListResponse)
def list_planning_sessions(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    request: Request,
    session: DbSession,
    limit: int = Query(default=50, ge=1, le=100),
    cursor: str | None = Query(default=None),
) -> PlanningSessionListResponse:
    """List planning sessions in a workspace-scoped project."""
    router_instance: StaticRouter = request.app.state.inference_router
    items, next_cursor = PlanningHarnessService(session, router=router_instance).list_sessions(
        workspace_id=workspace_id,
        project_id=project_id,
        limit=limit,
        cursor=parse_cursor(cursor),
    )
    return PlanningSessionListResponse(
        items=[PlanningSessionResponse.model_validate(item) for item in items],
        next_cursor=str(next_cursor) if next_cursor is not None else None,
    )


@router.get("/sessions/{session_id}", response_model=PlanningSessionResponse)
def get_planning_session(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session_id: uuid.UUID,
    request: Request,
    session: DbSession,
) -> PlanningSessionResponse:
    """Fetch a planning session and its execution log."""
    router_instance: StaticRouter = request.app.state.inference_router
    ps = PlanningHarnessService(session, router=router_instance).get_session(
        workspace_id=workspace_id,
        project_id=project_id,
        session_id=session_id,
    )
    return PlanningSessionResponse.model_validate(ps)


@router.post("/sessions/{session_id}/resume", response_model=PlanningSessionResponse)
def resume_planning_session(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session_id: uuid.UUID,
    request: Request,
    session: DbSession,
) -> PlanningSessionResponse:
    """Resume an interrupted or failed planning session."""
    router_instance: StaticRouter = request.app.state.inference_router
    ps = PlanningHarnessService(session, router=router_instance).resume_session(
        workspace_id=workspace_id,
        project_id=project_id,
        session_id=session_id,
    )
    return PlanningSessionResponse.model_validate(ps)


@router.post(
    "/ingest",
    response_model=PlanningIngestResponse,
    status_code=status.HTTP_201_CREATED,
)
def ingest_and_plan(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: PlanningIngestRequest,
    request: Request,
    session: DbSession,
) -> PlanningIngestResponse:
    """Convert an uploaded document via MarkItDown and run a Planning Agent session."""
    try:
        raw_bytes = base64.b64decode(payload.content_base64, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValidationFailedError("content_base64 is not valid base64.") from exc

    router_instance: StaticRouter = request.app.state.inference_router
    ps, doc = PlanningHarnessService(session, router=router_instance).ingest_and_plan(
        workspace_id=workspace_id,
        project_id=project_id,
        filename=payload.filename,
        content_bytes=raw_bytes,
        objective=payload.objective,
        requested_capabilities=payload.requested_capabilities,
    )
    return PlanningIngestResponse(
        session=PlanningSessionResponse.model_validate(ps),
        filename=doc.filename,
        ingested_char_count=doc.char_count,
        truncated=doc.truncated,
    )
