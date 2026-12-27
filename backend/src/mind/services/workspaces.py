"""Workspace service layer (one operation = one transaction)."""

from __future__ import annotations

import uuid

from sqlalchemy.orm import Session

from mind.domain.errors import ForbiddenError, NotFoundError, ValidationFailedError
from mind.repositories.models import Workspace
from mind.repositories.workspaces import WorkspaceRepository


class WorkspaceService:
    """Use cases for managing workspaces."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._repo = WorkspaceRepository(session)

    def create_workspace(
        self,
        *,
        name: str,
        owner_id: uuid.UUID | None = None,
    ) -> Workspace:
        """Create a workspace with a non-empty name."""
        cleaned = name.strip()
        if not cleaned:
            raise ValidationFailedError("Workspace name must not be blank.")
        workspace = self._repo.create(cleaned, owner_id=owner_id)
        self._session.commit()
        return workspace

    def get_workspace(
        self,
        workspace_id: uuid.UUID,
        *,
        owner_id: uuid.UUID | None = None,
    ) -> Workspace:
        """Return a workspace or raise NotFoundError / ForbiddenError."""
        workspace = self._repo.get_by_id(workspace_id)
        if workspace is None:
            raise NotFoundError(
                "Workspace not found.",
                details={"workspace_id": str(workspace_id)},
            )
        if owner_id is not None and workspace.owner_id != owner_id:
            raise ForbiddenError(
                "You do not have access to this workspace.",
                details={"workspace_id": str(workspace_id)},
            )
        return workspace

    def list_workspaces(
        self,
        *,
        limit: int = 50,
        cursor: uuid.UUID | None = None,
        owner_id: uuid.UUID | None = None,
    ) -> tuple[list[Workspace], uuid.UUID | None]:
        """List workspaces with bounded pagination."""
        if limit < 1 or limit > 100:
            raise ValidationFailedError("limit must be between 1 and 100.")
        return self._repo.list_page(limit=limit, cursor=cursor, owner_id=owner_id)
