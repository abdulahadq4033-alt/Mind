"""Pydantic request and response schemas for workspaces and projects."""

from __future__ import annotations

import uuid
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from mind.domain.errors import ValidationFailedError


def parse_cursor(cursor: str | None) -> uuid.UUID | None:
    """Parse an optional UUID cursor query parameter."""
    if cursor is None:
        return None
    try:
        return uuid.UUID(cursor)
    except ValueError as exc:
        raise ValidationFailedError(
            "Invalid pagination cursor.",
            details={"cursor": cursor},
        ) from exc


class WorkspaceCreate(BaseModel):
    """Payload to create a workspace."""

    name: str = Field(min_length=1, max_length=200)


class WorkspaceResponse(BaseModel):
    """Serialized workspace representation."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str


class WorkspaceListResponse(BaseModel):
    """Paginated list of workspaces."""

    items: list[WorkspaceResponse]
    next_cursor: str | None = None


class ProjectCreate(BaseModel):
    """Payload to create a project inside a workspace."""

    name: str = Field(min_length=1, max_length=200)


class ProjectResponse(BaseModel):
    """Serialized project representation."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    workspace_id: uuid.UUID
    name: str
    current_revision: int


class ProjectListResponse(BaseModel):
    """Paginated list of projects."""

    items: list[ProjectResponse]
    next_cursor: str | None = None


class NodeResponse(BaseModel):
    """Serialized graph node."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    key: str
    type: str
    title: str
    data: dict[str, Any]
    status: str
    provenance: str


class NodeListResponse(BaseModel):
    """Paginated list of graph nodes."""

    items: list[NodeResponse]
    next_cursor: str | None = None


class EdgeResponse(BaseModel):
    """Serialized graph edge."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    project_id: uuid.UUID
    source_id: uuid.UUID
    target_id: uuid.UUID
    type: str
    provenance: str


class EdgeListResponse(BaseModel):
    """Paginated list of graph edges."""

    items: list[EdgeResponse]
    next_cursor: str | None = None
