"""Infrastructure workspace REST endpoints."""

from __future__ import annotations

import uuid
from typing import Any

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field

from mind.api.deps import DbSession, require_owned_workspace
from mind.services.infrastructure import InfrastructureService, parse_docker_compose

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}/infrastructure",
    tags=["infrastructure"],
    dependencies=[Depends(require_owned_workspace)],
)


class SaveBlueprintRequest(BaseModel):
    """Payload to persist updated infrastructure resources and connections."""

    resources: list[dict[str, Any]]
    connections: list[dict[str, Any]]


class ParseComposeRequest(BaseModel):
    """Payload containing docker-compose.yml text to parse."""

    content: str = Field(min_length=5, max_length=100000)


class GenerateIacRequest(BaseModel):
    """Payload requesting IaC generation."""

    target: str = Field(default="docker-compose", min_length=2, max_length=64)


class ModifyInfraRequest(BaseModel):
    """Natural-language infrastructure modification request."""

    instruction: str = Field(min_length=2, max_length=2000)


@router.get("")
def get_infrastructure_blueprint(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
) -> dict[str, Any]:
    """Retrieve the project's persisted infrastructure blueprint and NetworkX topology analysis."""
    return InfrastructureService(session).get_blueprint(
        workspace_id=workspace_id, project_id=project_id
    )


@router.put("")
def save_infrastructure_blueprint(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: SaveBlueprintRequest,
    session: DbSession,
) -> dict[str, Any]:
    """Persist updated infrastructure resources and connections."""
    return InfrastructureService(session).save_blueprint(
        workspace_id=workspace_id,
        project_id=project_id,
        resources=payload.resources,
        connections=payload.connections,
    )


@router.post("/parse-compose")
def parse_compose_file(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: ParseComposeRequest,
    session: DbSession,
) -> dict[str, Any]:
    """Parse a docker-compose.yml file and persist the derived infrastructure topology."""
    parsed = parse_docker_compose(payload.content)
    return InfrastructureService(session).save_blueprint(
        workspace_id=workspace_id,
        project_id=project_id,
        resources=parsed["resources"],
        connections=parsed["connections"],
        source=parsed["source"],
    )


@router.post("/generate-iac")
def generate_iac(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: GenerateIacRequest,
    session: DbSession,
) -> dict[str, Any]:
    """Generate validated IaC configuration with secret placeholders."""
    return InfrastructureService(session).generate_iac(
        workspace_id=workspace_id, project_id=project_id, target=payload.target
    )


@router.post("/modify")
def modify_infrastructure(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: ModifyInfraRequest,
    session: DbSession,
) -> dict[str, Any]:
    """Apply a natural-language infrastructure modification and persist it."""
    return InfrastructureService(session).apply_nl_modification(
        workspace_id=workspace_id, project_id=project_id, instruction=payload.instruction
    )
