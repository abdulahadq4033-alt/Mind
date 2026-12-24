"""Workspace service layer (one operation = one transaction)."""

from __future__ import annotations

import uuid

from sqlalchemy.orm import Session

from mind.domain.errors import NotFoundError, ValidationFailedError
from mind.repositories.models import Workspace
from mind.repositories.workspaces import WorkspaceRepository


class WorkspaceService:
    """Use cases for managing workspaces."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._repo = WorkspaceRepository(session)

    def create_workspace(self, *, name: str) -> Workspace:
        """Create a workspace with a non-empty name."""
        cleaned = name.strip()
        if not cleaned:
            raise ValidationFailedError("Workspace name must not be blank.")
        workspace = self._repo.create(cleaned)
        self._session.commit()
        return workspace

    def get_workspace(self, workspace_id: uuid.UUID) -> Workspace:
        """Return a workspace or raise NotFoundError."""
        workspace = self._repo.get_by_id(workspace_id)
        if workspace is None:
            raise NotFoundError(
                "Workspace not found.",
                details={"workspace_id": str(workspace_id)},
            )
        return workspace

    def list_workspaces(
        self,
        *,
        limit: int = 50,
        cursor: uuid.UUID | None = None,
    ) -> tuple[list[Workspace], uuid.UUID | None]:
        """List workspaces with bounded pagination."""
        if limit < 1 or limit > 100:
            raise ValidationFailedError("limit must be between 1 and 100.")
        return self._repo.list_page(limit=limit, cursor=cursor)
