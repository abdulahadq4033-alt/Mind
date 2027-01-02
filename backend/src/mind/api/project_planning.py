"""Project-scoped plan generation, versioning, replanning, and stack decisions REST API."""

from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends, Request, status
from pydantic import BaseModel, Field

from mind.api.deps import DbSession, require_owned_workspace
from mind.domain.errors import NotFoundError
from mind.domain.project_plan import (
    PlanVersionResponse,
    PlanVersionSummary,
    ReplanResponse,
    StackDecisionInput,
    StackDecisionResponse,
)
from mind.inference.routing import StaticRouter
from mind.services.project_plan_service import ProjectPlanService

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}/planning",
    tags=["project-planning"],
    dependencies=[Depends(require_owned_workspace)],
)


class ProjectPlanGenerateRequest(BaseModel):
    """Create a plan version from a natural-language description."""

    description: str = Field(min_length=8, max_length=8000)
    name: str | None = Field(default=None, max_length=200)
    enable_live_github: bool = False
    use_model: bool = False


class ReplanRequest(BaseModel):
    """Preview or apply a requirement change to the current plan."""

    change_request: str = Field(min_length=3, max_length=4000)
    apply: bool = False
    tech_overrides: list[StackDecisionInput] = Field(default_factory=list)
    use_model: bool = False


class StackDecisionRequest(BaseModel):
    """Accept, reject, or replace recommended technologies."""

    decisions: list[StackDecisionInput] = Field(min_length=1)
    apply: bool = True


@router.post("/plan", response_model=PlanVersionResponse, status_code=status.HTTP_201_CREATED)
def generate_project_plan(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: ProjectPlanGenerateRequest,
    request: Request,
    session: DbSession,
) -> PlanVersionResponse:
    """Generate, validate, persist a plan version, and update the project workspace."""
    router_instance: StaticRouter = request.app.state.inference_router
    row, _plan = ProjectPlanService(session, router=router_instance).generate_and_persist(
        workspace_id=workspace_id,
        project_id=project_id,
        description=payload.description,
        name=payload.name,
        enable_live_github=payload.enable_live_github,
        use_model=payload.use_model,
    )
    return ProjectPlanService(session).to_version_response(row)


@router.get("/plan", response_model=PlanVersionResponse)
def get_latest_project_plan(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
) -> PlanVersionResponse:
    """Return the latest saved plan version for a project."""
    service = ProjectPlanService(session)
    row = service.get_latest(workspace_id=workspace_id, project_id=project_id)
    if row is None:
        raise NotFoundError(
            "No project plan exists for this project.",
            details={"project_id": str(project_id)},
        )
    return service.to_version_response(row)


@router.get("/plan/versions", response_model=list[PlanVersionSummary])
def list_project_plan_versions(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
) -> list[PlanVersionSummary]:
    """List saved plan versions newest first."""
    rows = ProjectPlanService(session).list_versions(
        workspace_id=workspace_id, project_id=project_id
    )
    return [
        PlanVersionSummary(
            id=str(row.id),
            project_id=str(row.project_id),
            version=row.version,
            change_summary=row.change_summary,
            parent_version=row.parent_version,
            created_at=row.created_at.isoformat(),
        )
        for row in rows
    ]


@router.get("/plan/versions/{version}", response_model=PlanVersionResponse)
def get_project_plan_version(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    version: int,
    session: DbSession,
) -> PlanVersionResponse:
    """Return a specific saved plan version."""
    service = ProjectPlanService(session)
    row = service.get_version(workspace_id=workspace_id, project_id=project_id, version=version)
    return service.to_version_response(row)


@router.post("/plan/replan", response_model=ReplanResponse)
def replan_project(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: ReplanRequest,
    request: Request,
    session: DbSession,
) -> ReplanResponse:
    """Preview or apply a requirement change with full impact analysis and version history."""
    router_instance: StaticRouter = request.app.state.inference_router
    service = ProjectPlanService(session, router=router_instance)
    plan, impact, row = service.replan(
        workspace_id=workspace_id,
        project_id=project_id,
        change_request=payload.change_request,
        apply=payload.apply,
        tech_overrides=payload.tech_overrides,
        use_model=payload.use_model,
    )
    return ReplanResponse(
        plan=plan,
        impact=impact,
        applied=payload.apply,
        version=service.to_version_response(row) if row is not None else None,
    )


@router.post("/plan/stack-decisions", response_model=StackDecisionResponse)
def update_stack_decisions(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: StackDecisionRequest,
    session: DbSession,
) -> StackDecisionResponse:
    """Accept, reject, or replace individual technology recommendations."""
    service = ProjectPlanService(session)
    plan, row = service.decide_stack(
        workspace_id=workspace_id,
        project_id=project_id,
        decisions=payload.decisions,
        apply=payload.apply,
    )
    return StackDecisionResponse(
        plan=plan,
        version=service.to_version_response(row) if row is not None else None,
    )
