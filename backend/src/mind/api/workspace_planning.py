"""Project-aware classification and workspace specification REST endpoints."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from mind.api.deps import DbSession
from mind.services.project_classifier import ProjectClassifierService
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
    """Generate and validate a research-driven workspace specification."""
    return WorkspaceResearchService(session).generate_workspace_specification(
        description=payload.description,
        project_name=payload.name,
        enable_live_github=payload.enable_live_github,
    )
