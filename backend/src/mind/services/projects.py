"""Project service layer (workspace-isolated, one operation = one transaction)."""

from __future__ import annotations

import uuid

from sqlalchemy.orm import Session

from mind.domain.errors import NotFoundError, ValidationFailedError
from mind.repositories.models import Project
from mind.repositories.projects import ProjectRepository
from mind.repositories.workspaces import WorkspaceRepository


class ProjectService:
    """Use cases for managing projects inside a workspace."""

    def __init__(self, session: Session) -> None:
        self._session = session
        self._workspaces = WorkspaceRepository(session)
        self._projects = ProjectRepository(session)

    def _require_workspace(self, workspace_id: uuid.UUID) -> None:
        if self._workspaces.get_by_id(workspace_id) is None:
            raise NotFoundError(
                "Workspace not found.",
                details={"workspace_id": str(workspace_id)},
            )

    def create_project(self, *, workspace_id: uuid.UUID, name: str) -> Project:
        """Create a project inside an existing workspace."""
        self._require_workspace(workspace_id)
        cleaned = name.strip()
        if not cleaned:
            raise ValidationFailedError("Project name must not be blank.")
        project = self._projects.create(workspace_id=workspace_id, name=cleaned)
        self._session.commit()
        return project

    def get_project(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> Project:
        """Fetch a project scoped to workspace_id, or raise NotFoundError."""
        project = self._projects.get_by_id(workspace_id=workspace_id, project_id=project_id)
        if project is None:
            raise NotFoundError(
                "Project not found.",
                details={"workspace_id": str(workspace_id), "project_id": str(project_id)},
            )
        return project

    def list_projects(
        self,
        *,
        workspace_id: uuid.UUID,
        limit: int = 50,
        cursor: uuid.UUID | None = None,
    ) -> tuple[list[Project], uuid.UUID | None]:
        """List projects belonging to workspace_id."""
        self._require_workspace(workspace_id)
        if limit < 1 or limit > 100:
            raise ValidationFailedError("limit must be between 1 and 100.")
        return self._projects.list_page(workspace_id=workspace_id, limit=limit, cursor=cursor)
