"""Phase 5 REST endpoints for traceability, drift detection, and context packs."""

from __future__ import annotations

import uuid

from fastapi import APIRouter

from mind.api.deps import DbSession
from mind.api.schemas import (
    ContextPackRequest,
    ContextPackResponse,
    DriftCheckRequest,
    DriftCheckResponse,
    DriftItemResponse,
    TraceabilityItemResponse,
    TraceabilityResponse,
)
from mind.services.verification import VerificationService

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}/verification",
    tags=["verification"],
)


@router.get("/traceability/{requirement_id}", response_model=TraceabilityResponse)
def get_requirement_traceability(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    requirement_id: uuid.UUID,
    session: DbSession,
) -> TraceabilityResponse:
    """Trace a requirement node to linked implementation tasks."""
    req_key, items = VerificationService(session).trace_requirement(
        workspace_id=workspace_id,
        project_id=project_id,
        requirement_id=requirement_id,
    )
    return TraceabilityResponse(
        requirement_key=req_key,
        tasks=[
            TraceabilityItemResponse(
                task_key=i.task_key,
                task_title=i.task_title,
                task_status=i.task_status,
                distance=i.distance,
                path=i.path,
            )
            for i in items
        ],
    )


@router.post("/drift", response_model=DriftCheckResponse)
def check_drift(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: DriftCheckRequest,
    session: DbSession,
) -> DriftCheckResponse:
    """Detect seeded or live OpenAPI and PostgreSQL schema deviations."""
    items = VerificationService(session).check_drift(
        workspace_id=workspace_id,
        project_id=project_id,
        openapi_paths=payload.openapi_paths,
        check_db_schema=payload.check_db_schema,
    )
    return DriftCheckResponse(
        items=[
            DriftItemResponse(
                kind=i.kind,
                node_key=i.node_key,
                target=i.target,
                detail=i.detail,
            )
            for i in items
        ]
    )


@router.post("/context-pack", response_model=ContextPackResponse)
def build_context_pack(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: ContextPackRequest,
    session: DbSession,
) -> ContextPackResponse:
    """Package a bounded context subgraph respecting max_nodes and max_chars."""
    pack = VerificationService(session).package_context(
        workspace_id=workspace_id,
        project_id=project_id,
        seed_keys=payload.seed_keys,
        max_nodes=payload.max_nodes,
        max_chars=payload.max_chars,
    )
    return ContextPackResponse(
        nodes=pack.nodes,
        edges=pack.edges,
        total_chars=pack.total_chars,
        truncated=pack.truncated,
    )
