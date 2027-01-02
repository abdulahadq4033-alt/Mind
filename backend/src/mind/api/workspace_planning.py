"""Project-aware classification and workspace specification REST endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Request
from pydantic import BaseModel, Field

from mind.api.deps import DbSession
from mind.inference.routing import StaticRouter
from mind.services.project_classifier import ProjectClassifierService
from mind.services.project_plan_service import ProjectPlanService
from mind.services.workspace_research import WorkspaceResearchService

router = APIRouter(prefix="/api/v1/planning", tags=["workspace-planning"])


class ClassifyRequest(BaseModel):
    """Natural-language project description to classify."""

    description: str = Field(min_length=4, max_length=6000)
    name: str | None = Field(default=None, max_length=200)


class GenerateWorkspaceRequest(BaseModel):
    """Request to classify, research, generate, and validate a workspace spec."""

    description: str = Field(min_length=4, max_length=6000)
    name: str = Field(default="New Project", max_length=200)
    enable_live_github: bool = True
    use_model: bool = False


@router.post("/classify")
def classify_project(payload: ClassifyRequest) -> dict[str, Any]:
    """Classify a natural-language project description."""
    classification = ProjectClassifierService().classify(payload.description, name=payload.name)
    return classification.to_dict()


@router.post("/generate")
def generate_workspace_spec(
    payload: GenerateWorkspaceRequest,
    session: DbSession,
) -> dict[str, Any]:
    """Generate and validate a research-driven workspace specification and plan."""
    return WorkspaceResearchService(session).generate_workspace_specification(
        description=payload.description,
        project_name=payload.name,
        enable_live_github=payload.enable_live_github,
    )


@router.post("/plan")
def preview_project_plan(
    payload: GenerateWorkspaceRequest,
    request: Request,
    session: DbSession,
) -> dict[str, Any]:
    """Generate a complete plan with tech stack recommendations and workspace definition."""
    router_instance: StaticRouter = request.app.state.inference_router
    plan, classification, research = ProjectPlanService(
        session, router=router_instance
    ).build_preview(
        description=payload.description,
        name=payload.name,
        enable_live_github=payload.enable_live_github,
        use_model=payload.use_model,
    )
    return {
        "plan": plan.model_dump(mode="json"),
        "workspace_type": plan.category,
        "classification": classification.to_dict(),
        "workspace_definition": plan.workspace_definition.model_dump(mode="json"),
        "nodes": [n.model_dump() for n in plan.architecture.nodes],
        "dependencies": [e.model_dump() for e in plan.architecture.edges],
        "repository_references": plan.repository_references,
        "validation": {
            "valid": plan.validation.valid,
            "issues": [issue.message for issue in plan.validation.issues],
        },
        "research_provenance": {
            "queries": research.get("queries", []),
            "cached": research.get("cached", False),
        },
    }
