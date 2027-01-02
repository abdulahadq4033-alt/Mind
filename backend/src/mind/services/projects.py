"""Project service layer (workspace-isolated, one operation = one transaction)."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.orm import Session

from mind.domain.errors import NotFoundError, ValidationFailedError
from mind.repositories.models import ActivityEvent, Project
from mind.repositories.projects import ProjectRepository
from mind.repositories.workspaces import WorkspaceRepository
from mind.services.workspace_sync import WorkspaceStateSyncService

_VALID_STATUSES = frozenset({"Active", "Planning", "Review", "Archived"})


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

    def create_project(
        self,
        *,
        workspace_id: uuid.UUID,
        name: str,
        description: str = "",
        template_id: str = "blank",
        status: str = "Active",
        category: str | None = None,
        workspace_state: dict[str, Any] | None = None,
    ) -> Project:
        """Create a project inside an existing workspace."""
        self._require_workspace(workspace_id)
        cleaned = name.strip()
        if not cleaned:
            raise ValidationFailedError("Project name must not be blank.")
        if status not in _VALID_STATUSES:
            raise ValidationFailedError(f"Invalid project status: {status}")
        project = self._projects.create(
            workspace_id=workspace_id,
            name=cleaned,
            description=description.strip(),
            template_id=template_id.strip() or "blank",
            status=status,
            category=category,
            workspace_state=workspace_state,
        )
        if workspace_state:
            WorkspaceStateSyncService(self._session).sync_project(project)
        self._projects.create_activity(
            workspace_id=workspace_id,
            project_id=project.id,
            project_name=project.name,
            kind="architecture",
            message=f'Created project "{project.name}".',
        )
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
        search: str | None = None,
        status: str | None = None,
    ) -> tuple[list[Project], uuid.UUID | None]:
        """List projects belonging to workspace_id."""
        self._require_workspace(workspace_id)
        if limit < 1 or limit > 100:
            raise ValidationFailedError("limit must be between 1 and 100.")
        if status is not None and status not in _VALID_STATUSES:
            raise ValidationFailedError(f"Invalid project status: {status}")
        return self._projects.list_page(
            workspace_id=workspace_id,
            limit=limit,
            cursor=cursor,
            search=search,
            status=status,
        )

    def update_project(
        self,
        *,
        workspace_id: uuid.UUID,
        project_id: uuid.UUID,
        name: str | None = None,
        description: str | None = None,
        status: str | None = None,
        category: str | None = None,
        workspace_state: dict[str, Any] | None = None,
        touch_accessed: bool = False,
        activity_kind: str | None = None,
        activity_message: str | None = None,
    ) -> Project:
        """Update project metadata or workspace state."""
        project = self.get_project(workspace_id=workspace_id, project_id=project_id)
        cleaned_name: str | None = None
        if name is not None:
            cleaned_name = name.strip()
            if not cleaned_name:
                raise ValidationFailedError("Project name must not be blank.")
        if status is not None and status not in _VALID_STATUSES:
            raise ValidationFailedError(f"Invalid project status: {status}")

        updated = self._projects.update(
            project,
            name=cleaned_name,
            description=description,
            status=status,
            category=category,
            workspace_state=workspace_state,
            touch_accessed=touch_accessed,
        )
        if workspace_state is not None:
            WorkspaceStateSyncService(self._session).sync_project(updated)
        if activity_message:
            self._projects.create_activity(
                workspace_id=workspace_id,
                project_id=updated.id,
                project_name=updated.name,
                kind=activity_kind or "architecture",
                message=activity_message,
            )
        self._session.commit()
        return updated

    def delete_project(self, *, workspace_id: uuid.UUID, project_id: uuid.UUID) -> None:
        """Delete a project scoped to workspace_id."""
        project = self.get_project(workspace_id=workspace_id, project_id=project_id)
        self._projects.delete(project)
        self._session.commit()

    def list_activity(self, *, workspace_id: uuid.UUID, limit: int = 20) -> list[ActivityEvent]:
        """List recent activity events in a workspace."""
        self._require_workspace(workspace_id)
        if limit < 1 or limit > 100:
            raise ValidationFailedError("limit must be between 1 and 100.")
        return self._projects.list_activity(workspace_id=workspace_id, limit=limit)
