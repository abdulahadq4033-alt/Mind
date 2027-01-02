"""UI/UX User Flow & Interaction Graph REST endpoints."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Depends, Response, status
from pydantic import BaseModel, ConfigDict, Field

from mind.api.deps import DbSession, require_owned_workspace
from mind.services.flows import FlowGraphService

router = APIRouter(
    prefix="/api/v1/workspaces/{workspace_id}/projects/{project_id}/flows",
    tags=["flows"],
    dependencies=[Depends(require_owned_workspace)],
)


class FlowGraphCreate(BaseModel):
    """Create a persistent UI/UX directed multigraph."""

    name: str = Field(min_length=1, max_length=200)
    graph_payload: dict[str, Any] = Field(default_factory=dict)


class FlowGraphUpdate(BaseModel):
    """Update a persistent UI/UX directed multigraph."""

    name: str | None = Field(default=None, min_length=1, max_length=200)
    graph_payload: dict[str, Any] | None = None


class FlowGraphResponse(BaseModel):
    """Serialized UI/UX flow graph."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    name: str
    graph_payload: dict[str, Any]
    created_at: datetime
    updated_at: datetime


@router.post("", response_model=FlowGraphResponse, status_code=status.HTTP_201_CREATED)
def create_flow_graph(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    payload: FlowGraphCreate,
    session: DbSession,
) -> FlowGraphResponse:
    """Persist a new UI/UX flow graph."""
    record = FlowGraphService(session).create_flow(
        workspace_id=workspace_id,
        project_id=project_id,
        name=payload.name,
        graph_payload=payload.graph_payload,
    )
    return FlowGraphResponse.model_validate(record)


@router.get("", response_model=list[FlowGraphResponse])
def list_flow_graphs(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    session: DbSession,
) -> list[FlowGraphResponse]:
    """List persisted UI/UX flow graphs for the project."""
    records = FlowGraphService(session).list_flows(
        workspace_id=workspace_id, project_id=project_id
    )
    return [FlowGraphResponse.model_validate(item) for item in records]


@router.get("/{flow_id}", response_model=FlowGraphResponse)
def get_flow_graph(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    flow_id: uuid.UUID,
    session: DbSession,
) -> FlowGraphResponse:
    """Fetch a UI/UX flow graph."""
    record = FlowGraphService(session).get_flow(
        workspace_id=workspace_id, project_id=project_id, flow_id=flow_id
    )
    return FlowGraphResponse.model_validate(record)


@router.patch("/{flow_id}", response_model=FlowGraphResponse)
def update_flow_graph(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    flow_id: uuid.UUID,
    payload: FlowGraphUpdate,
    session: DbSession,
) -> FlowGraphResponse:
    """Update a UI/UX flow graph."""
    record = FlowGraphService(session).update_flow(
        workspace_id=workspace_id,
        project_id=project_id,
        flow_id=flow_id,
        name=payload.name,
        graph_payload=payload.graph_payload,
    )
    return FlowGraphResponse.model_validate(record)


@router.delete("/{flow_id}", status_code=status.HTTP_204_NO_CONTENT, response_class=Response)
def delete_flow_graph(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    flow_id: uuid.UUID,
    session: DbSession,
) -> Response:
    """Delete a UI/UX flow graph."""
    FlowGraphService(session).delete_flow(
        workspace_id=workspace_id, project_id=project_id, flow_id=flow_id
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/{flow_id}/analyze")
def analyze_flow_graph(
    workspace_id: uuid.UUID,
    project_id: uuid.UUID,
    flow_id: uuid.UUID,
    session: DbSession,
) -> dict[str, Any]:
    """Analyze a UI/UX directed multigraph for dead ends, unreachable pages, and cycles."""
    return FlowGraphService(session).analyze_flow(
        workspace_id=workspace_id, project_id=project_id, flow_id=flow_id
    )
